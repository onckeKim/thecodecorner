"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { assertReviewer, AuthorizationError } from "@/server/auth/session";

/**
 * Review actions. assertReviewer() checks the role on the server; the database functions check
 * it again (can_review_projects), validate the state transition, the rubric scores and the
 * pass mark, calculate the score and apply lesson completion in one transaction.
 */

export type ReviewFormState = { status: "idle" } | { status: "error"; message: string; conflict?: boolean };

const KNOWN = ["critical requirement", "required deliverable", "isn't under review", "changed since you opened it", "whole-number score", "don't match this project's rubric", "A pass needs", "Explain what", "your own submission", "isn't waiting for review", "Only reviewers"];
const friendly = (m: string | undefined, fallback: string) => (m && KNOWN.some((k) => m.includes(k)) ? m : fallback);

async function guard(): Promise<string | null> {
  try {
    await assertReviewer();
    return null;
  } catch (e) {
    return e instanceof AuthorizationError ? "Only reviewers can do this." : "Your session has expired. Please sign in again.";
  }
}

export async function startReviewAction(_prev: ReviewFormState, formData: FormData): Promise<ReviewFormState> {
  const denied = await guard();
  if (denied) return { status: "error", message: denied };
  const id = z.uuid().safeParse(formData.get("submissionId"));
  if (!id.success) return { status: "error", message: "Invalid request." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("start_project_review", { p_submission_id: id.data });
  if (error) return { status: "error", message: friendly(error.message, "The review couldn’t be started. Please try again.") };
  revalidatePath("/admin/reviews");
  redirect(`/admin/reviews/${id.data}`);
}

const reviewInput = z.object({
  submissionId: z.uuid(),
  expectedUpdatedAt: z.string().min(10).max(40),
  outcome: z.enum(["passed", "changes_requested", "not_passed"]),
  feedback: z.string().max(10000),
  strengths: z.string().max(5000),
  improvements: z.string().max(5000),
  nextSteps: z.string().max(5000),
  scores: z.array(z.object({ criterionId: z.uuid(), points: z.number().int().min(0).max(1000), feedback: z.string().max(2000) })).min(1).max(50),
  checks: z.array(z.uuid()).max(50),
});

export async function submitReviewAction(_prev: ReviewFormState, formData: FormData): Promise<ReviewFormState> {
  const denied = await guard();
  if (denied) return { status: "error", message: denied };
  const criterionIds = formData.getAll("criterionId").map(String);
  const parsed = reviewInput.safeParse({
    submissionId: formData.get("submissionId"),
    expectedUpdatedAt: formData.get("expectedUpdatedAt"),
    outcome: formData.get("outcome"),
    feedback: String(formData.get("feedback") ?? ""),
    strengths: String(formData.get("strengths") ?? ""),
    improvements: String(formData.get("improvements") ?? ""),
    nextSteps: String(formData.get("nextSteps") ?? ""),
    scores: criterionIds.map((id) => ({
      criterionId: id,
      points: formData.get(`points:${id}`) === "" ? NaN : Number(formData.get(`points:${id}`)),
      feedback: String(formData.get(`feedback:${id}`) ?? ""),
    })),
    checks: formData.getAll("check").map(String),
  });
  if (!parsed.success) {
    const scoreIssue = parsed.error.issues.some((i) => i.path[0] === "scores");
    return { status: "error", message: scoreIssue ? "Give every criterion a whole-number score." : parsed.error.issues.some((i) => i.path[0] === "outcome") ? "Choose an outcome." : "Check the review form." };
  }
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_project_review", {
    p_submission_id: d.submissionId,
    p_outcome: d.outcome,
    p_scores: d.scores.map((s) => ({ criterion_id: s.criterionId, points: s.points, feedback: s.feedback })),
    p_feedback: d.feedback,
    p_strengths: d.strengths,
    p_improvements: d.improvements,
    p_next_steps: d.nextSteps,
    p_expected_updated_at: d.expectedUpdatedAt,
    // Only ticked requirements are sent; the database records the rest as not met.
    p_checks: d.checks.map((id) => ({ requirement_id: id, met: true })),
  });
  if (error) {
    const conflict = error.message.includes("changed since") || error.message.includes("isn't under review");
    return { status: "error", conflict, message: friendly(error.message, "The review couldn’t be saved. Please try again.") };
  }
  revalidatePath("/admin/reviews");
  redirect(`/admin/reviews/${d.submissionId}?saved=1`);
}
