"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { routes } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/server/auth/session";
import { checkRateLimit } from "@/server/security/rate-limit";

/**
 * Assessment actions. The browser only ever asks to start an attempt, save an answer
 * (option ids or text) or submit an attempt. Ownership, attempt limits, timing, scoring
 * and completion are decided by the database functions these call.
 */

const slug = z.string().regex(/^[a-z0-9-]+$/).max(100);
const lessonRef = z.object({ pathSlug: slug, courseSlug: slug, moduleSlug: slug, lessonSlug: slug });

/** Messages raised by the database functions that are written for learners. */
const KNOWN = [
  "not enrolled",
  "locked",
  "not found",
  "used all",
  "isn't available yet",
  "already been submitted",
  "Choose one answer",
  "Invalid answer option",
  "at most 500 characters",
  "Not authenticated",
];
const friendly = (message: string, fallback: string) =>
  KNOWN.some((k) => message.includes(k)) ? message.replace("Not authenticated", "Your session has expired. Please sign in again.") : fallback;

export type StartAssessmentState = { status: "idle" } | { status: "error"; message: string };

/** Starts a new attempt or resumes the active one, then opens it. */
export async function startAssessmentAction(_prev: StartAssessmentState, formData: FormData): Promise<StartAssessmentState> {
  const viewer = await getViewer();
  if (!viewer) return { status: "error", message: "Your session has expired. Please sign in again." };
  const assessmentId = z.uuid().safeParse(formData.get("assessmentId"));
  const ref = lessonRef.safeParse(Object.fromEntries(formData));
  if (!assessmentId.success || !ref.success) return { status: "error", message: "Invalid request." };
  if (!(await checkRateLimit("quizStartUser", viewer.id)).ok) return { status: "error", message: "Too many attempts started in a short time. Wait a few minutes and try again." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_assessment_attempt", { p_assessment_id: assessmentId.data });
  if (error || !data) {
    return { status: "error", message: friendly(error?.message ?? "", "We couldn’t start the assessment. Please try again.") };
  }
  const { pathSlug, courseSlug, moduleSlug, lessonSlug } = ref.data;
  redirect(routes.assessmentAttempt(pathSlug, courseSlug, moduleSlug, lessonSlug, data));
}

export type SaveAnswerResult =
  | { ok: true; answered: boolean }
  | { ok: false; expired?: boolean; submitted?: boolean; message: string };

/** Saves one answer of the learner's active attempt. Called on every selection change. */
export async function saveAnswerAction(input: { attemptQuestionId: string; optionIds?: string[]; text?: string | null }): Promise<SaveAnswerResult> {
  const parsed = z
    .object({
      attemptQuestionId: z.uuid(),
      optionIds: z.array(z.uuid()).max(20).optional(),
      text: z.string().max(500).nullable().optional(),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, message: "That answer couldn’t be saved." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_assessment_answer", {
    p_attempt_question_id: parsed.data.attemptQuestionId,
    p_option_ids: parsed.data.optionIds ?? null,
    p_text: parsed.data.text ?? null,
  });
  if (error) {
    if (error.message.includes("already been submitted")) return { ok: false, submitted: true, message: "This attempt has already been submitted." };
    return { ok: false, message: friendly(error.message, "Your answer may not have been saved. Check your connection and try again.") };
  }
  const result = (data ?? {}) as { saved?: boolean; expired?: boolean; answered?: boolean };
  if (result.expired) return { ok: false, expired: true, message: "Time is up. Your saved answers have been submitted." };
  return { ok: true, answered: !!result.answered };
}

export type SubmitResult = { ok: true; resultHref: string } | { ok: false; message: string };

/** Submits the attempt (idempotent) and returns where its result lives. */
export async function submitAttemptAction(input: { attemptId: string; pathSlug: string; courseSlug: string; moduleSlug: string; lessonSlug: string }): Promise<SubmitResult> {
  const parsed = lessonRef.extend({ attemptId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "Invalid request." };
  const viewer = await getViewer();
  if (!viewer) return { ok: false, message: "Your session has expired. Sign in again; your saved answers are kept." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_assessment_attempt", { p_attempt_id: parsed.data.attemptId });
  if (error) {
    return { ok: false, message: friendly(error.message, "We couldn’t submit your attempt. Your answers are saved, so please try again.") };
  }
  const { pathSlug, courseSlug, moduleSlug, lessonSlug, attemptId } = parsed.data;
  revalidatePath(routes.learnPath(pathSlug), "layout");
  revalidatePath(routes.dashboard);
  return { ok: true, resultHref: routes.assessmentResult(pathSlug, courseSlug, moduleSlug, lessonSlug, attemptId) };
}
