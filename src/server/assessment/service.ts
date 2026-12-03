import "server-only";

import { cache } from "react";
import { z } from "zod";

import { assessmentState, type AssessmentState, type AttemptSummary } from "@/lib/assessment/state";
import { createClient } from "@/lib/supabase/server";
import { DataAccessError } from "@/server/curriculum/service";
import type { AssessmentType } from "@/types/database";
import { logEvent } from "@/server/observability/log";

/**
 * Assessment service (read side).
 *
 * Learners read assessment settings, question wording and options through RLS; those
 * tables never contain correctness. Answer keys live in assessment_question_keys (admin
 * only). Attempts are created, answered, scored and read through database functions
 * (start_assessment_attempt, save_assessment_answer, submit_assessment_attempt,
 * get_assessment_attempt), so the browser never sees keys before submission and never
 * decides a score.
 */

export type AssessmentSummary = {
  id: string;
  title: string;
  description: string | null;
  type: AssessmentType;
  lessonId: string | null;
  passMark: number;
  timeLimitSeconds: number | null;
  maxAttempts: number | null;
  required: boolean;
  questionCount: number;
  totalPoints: number;
  showAnswers: boolean;
  showExplanations: boolean;
  attempts: AttemptSummary[];
  state: AssessmentState;
};

type AttemptRow = {
  id: string;
  assessment_id: string;
  attempt_number: number;
  status: "in_progress" | "submitted";
  percent: number | null;
  passed: boolean | null;
  points_earned: number | null;
  points_available: number | null;
  started_at: string;
  expires_at: string | null;
  submitted_at: string | null;
  submission_reason: "learner" | "time_limit" | null;
};

const toAttempt = (a: AttemptRow): AttemptSummary => ({
  id: a.id,
  attemptNumber: a.attempt_number,
  status: a.status,
  percent: a.percent == null ? null : Number(a.percent),
  passed: a.passed,
  pointsEarned: a.points_earned,
  pointsAvailable: a.points_available,
  startedAt: a.started_at,
  expiresAt: a.expires_at,
  submittedAt: a.submitted_at,
  submissionReason: a.submission_reason,
});

const ATTEMPT_COLUMNS =
  "id, assessment_id, attempt_number, status, percent, passed, points_earned, points_available, started_at, expires_at, submitted_at, submission_reason";

/** Published assessments attached to the given lessons, with the learner's own attempts. */
export const getAssessmentsForLessons = cache(async (userId: string, lessonIdsKey: string): Promise<AssessmentSummary[]> => {
  const lessonIds = lessonIdsKey.split(",").filter(Boolean);
  if (!lessonIds.length) return [];
  const supabase = await createClient();
  const { data: rows, error } = await supabase
    .from("assessments")
    .select(
      "id, title, description, assessment_type, lesson_id, pass_mark_percent, time_limit_seconds, max_attempts, required_for_completion, show_answers_after_submission, show_explanations, status, sort_order",
    )
    .in("lesson_id", lessonIds)
    .eq("status", "published")
    .order("sort_order")
    .order("title");
  if (error) throw new DataAccessError("assessments", error);
  const ids = (rows ?? []).map((r) => r.id);
  if (!ids.length) return [];

  const [questions, attempts] = await Promise.all([
    supabase.from("assessment_questions").select("assessment_id, points").in("assessment_id", ids).eq("is_active", true),
    supabase.from("assessment_attempts").select(ATTEMPT_COLUMNS).in("assessment_id", ids).eq("user_id", userId).order("attempt_number"),
  ]);
  if (questions.error) throw new DataAccessError("assessment questions", questions.error);
  if (attempts.error) throw new DataAccessError("your assessment attempts", attempts.error);

  const now = new Date();
  return (rows ?? []).map((r) => {
    const qs = (questions.data ?? []).filter((q) => q.assessment_id === r.id);
    const mine = (attempts.data ?? []).filter((a) => a.assessment_id === r.id).map(toAttempt);
    return {
      id: r.id,
      title: r.title,
      description: r.description,
      type: r.assessment_type,
      lessonId: r.lesson_id,
      passMark: r.pass_mark_percent,
      timeLimitSeconds: r.time_limit_seconds,
      maxAttempts: r.max_attempts,
      required: r.required_for_completion,
      questionCount: qs.length,
      totalPoints: qs.reduce((sum, q) => sum + q.points, 0),
      showAnswers: r.show_answers_after_submission,
      showExplanations: r.show_explanations,
      attempts: mine,
      state: assessmentState(r.max_attempts, mine, now),
    };
  });
});

export async function getLessonAssessments(userId: string, lessonId: string): Promise<AssessmentSummary[]> {
  return getAssessmentsForLessons(userId, lessonId);
}

/** Short learner-facing state per lesson ("Passed · best 92%"), for course navigation. */
export async function getAssessmentLabels(userId: string, lessonIds: string[]): Promise<Record<string, string>> {
  const all = await getAssessmentsForLessons(userId, [...lessonIds].sort().join(","));
  const out: Record<string, string> = {};
  for (const a of all) {
    if (!a.lessonId || out[a.lessonId]) continue;
    const s = a.state;
    const best = s.bestPercent != null ? ` · best ${Number(s.bestPercent.toFixed(2))}%` : "";
    out[a.lessonId] =
      s.kind === "passed" ? `Passed${best}`
      : s.kind === "in_progress" ? "Attempt in progress"
      : s.kind === "retry_available" ? `Not passed yet${best}`
      : s.kind === "attempts_exhausted" ? `Attempts used up${best}`
      : "";
  }
  return out;
}

// ---------------------------------------------------------------------------
// Attempt view (from get_assessment_attempt)
// ---------------------------------------------------------------------------
const option = z.object({ id: z.string(), text: z.string() });
const question = z.object({
  id: z.string(),
  position: z.number(),
  question_type: z.enum(["single_choice", "multiple_choice", "true_false", "short_answer"]),
  prompt: z.string(),
  code: z.object({ language: z.string().default("text"), code: z.string() }).nullable().catch(null),
  points: z.number(),
  options: z.array(option),
  selected_option_ids: z.array(z.string()),
  text_response: z.string().nullable(),
  answered: z.boolean(),
  is_correct: z.boolean().nullable().optional(),
  points_earned: z.number().nullable().optional(),
  correct_option_ids: z.array(z.string()).optional(),
  accepted_answer: z.string().nullable().optional(),
  explanation: z.string().nullable().optional(),
});
const attemptView = z.object({
  server_now: z.string(),
  attempt: z.object({
    id: z.string(),
    attempt_number: z.number(),
    status: z.enum(["in_progress", "submitted"]),
    started_at: z.string(),
    expires_at: z.string().nullable(),
    submitted_at: z.string().nullable(),
    submission_reason: z.enum(["learner", "time_limit"]).nullable(),
    points_earned: z.number().nullable(),
    points_available: z.number().nullable(),
    percent: z.coerce.number().nullable(),
    passed: z.boolean().nullable(),
  }),
  assessment: z.object({
    id: z.string(),
    title: z.string(),
    description: z.string().nullable(),
    assessment_type: z.enum(["quiz", "knowledge_check", "module_assessment", "course_assessment"]),
    pass_mark_percent: z.number(),
    time_limit_seconds: z.number().nullable(),
    max_attempts: z.number().nullable(),
    required_for_completion: z.boolean(),
    show_answers_after_submission: z.boolean(),
    show_explanations: z.boolean(),
    lesson_id: z.string().nullable(),
  }),
  questions: z.array(question),
});

export type AttemptView = z.infer<typeof attemptView>;
export type AttemptQuestion = AttemptView["questions"][number];

/**
 * The signed-in learner's attempt (null if it doesn't exist or isn't theirs). Expired timed
 * attempts are scored by the database before they are returned.
 */
export async function getAttemptView(attemptId: string): Promise<AttemptView | null> {
  if (!z.uuid().safeParse(attemptId).success) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_assessment_attempt", { p_attempt_id: attemptId });
  if (error) {
    if (error.code === "P0002") return null;
    throw new DataAccessError("your attempt", error);
  }
  const parsed = attemptView.safeParse(data);
  if (!parsed.success) {
    logEvent("error", "assessment.unexpected_attempt_payload", { attemptId, issues: parsed.error.issues.slice(0, 3) });
    throw new DataAccessError("your attempt");
  }
  return parsed.data;
}

// ---------------------------------------------------------------------------
// Activity
// ---------------------------------------------------------------------------
export type AssessmentActivity = {
  assessmentId: string;
  title: string;
  lessonId: string | null;
  submittedAt: string;
  passed: boolean;
};

/** Latest submitted attempt per assessment (for the dashboard's recent activity). */
export const getAssessmentActivity = cache(async (userId: string): Promise<AssessmentActivity[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("assessment_attempts")
    .select("assessment_id, submitted_at, passed")
    .eq("user_id", userId)
    .eq("status", "submitted")
    .order("submitted_at", { ascending: false })
    .limit(50);
  if (error) throw new DataAccessError("your assessment activity", error);
  const latest = new Map<string, { submittedAt: string; passed: boolean }>();
  for (const row of data ?? []) {
    if (!latest.has(row.assessment_id) && row.submitted_at) latest.set(row.assessment_id, { submittedAt: row.submitted_at, passed: !!row.passed });
  }
  if (!latest.size) return [];
  const { data: meta, error: metaError } = await supabase.from("assessments").select("id, title, lesson_id").in("id", [...latest.keys()]);
  if (metaError) throw new DataAccessError("assessments", metaError);
  return (meta ?? []).map((m) => ({ assessmentId: m.id, title: m.title, lessonId: m.lesson_id, ...latest.get(m.id)! }));
});

// ---------------------------------------------------------------------------
// Exercises (structure only until the exercise engine phase)
// ---------------------------------------------------------------------------
export const getLessonExercises = cache(async (lessonId: string): Promise<Array<{ id: string; title: string; type: string }>> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("exercises")
    .select("id, title, exercise_type")
    .eq("lesson_id", lessonId)
    .eq("status", "published")
    .order("sort_order");
  if (error) throw new DataAccessError("exercises", error);
  return (data ?? []).map((e) => ({ id: e.id, title: e.title, type: e.exercise_type }));
});
