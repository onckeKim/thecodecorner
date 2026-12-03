"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { compareResults, type FeedbackCode } from "@/lib/sql/compare";
import { friendlySqlError, TIMEOUT_ERROR, type SqlErrorCode } from "@/lib/sql/errors";
import { checkSqlPolicy, SQL_LIMITS } from "@/lib/sql/policy";
import { routes } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/server/auth/session";
import { logEvent } from "@/server/observability/log";
import { checkRateLimit } from "@/server/security/rate-limit";

import { DATASET_SQL } from "./datasets.generated";
import { executeSandboxed } from "./executor";
import { GradingNotConfiguredError, nowSeconds, signAttempt, signKeyRequest } from "./signing";

/**
 * Trusted SQL challenge grading.
 *
 * The browser only sends "grade this query for this challenge". This server action:
 *  1. identifies the learner from the session;
 *  2. checks the statement policy;
 *  3. asks the database (signed request, learner's session) for the protected expected
 *     result: the database checks enrolment, locks, publication, attempt and rate limits;
 *  4. checks the bundled dataset matches the challenge's dataset version (checksum);
 *  5. runs the query in the isolated sandbox (worker thread, fresh in-memory dataset,
 *     read-only, heap limit, timeout) and compares the result;
 *  6. records the attempt (signed) and lets the database apply lesson completion;
 *  7. returns feedback that never includes the expected result.
 */

export type SubmitChallengeResult =
  | {
      ok: true;
      passed: boolean;
      kind: "result" | "sql_error" | "rejected";
      code: FeedbackCode | SqlErrorCode | "rejected";
      title: string;
      message: string;
      attemptNumber: number;
      lessonCompleted: boolean;
      challengePassed: boolean;
      /** What the learner's query returned (for display; never the expected result). */
      summary?: { columns: string[]; rowCount: number };
    }
  | { ok: false; kind: "not_counted"; title: string; message: string };

const input = z.object({
  exerciseId: z.uuid(),
  sql: z.string().max(SQL_LIMITS.maxQueryLength + 1000),
  requestId: z.uuid(),
  pathSlug: z.string().regex(/^[a-z0-9-]+$/).max(100),
});

/** One grading run per learner at a time on this server instance. */
const inFlight = new Set<string>();

const KNOWN_DB_MESSAGES = ["locked", "not enrolled", "not found", "used all", "Too many submissions", "isn't available yet"];
const dbMessage = (m: string) => (KNOWN_DB_MESSAGES.some((k) => m.includes(k)) ? m : null);

const keySchema = z.object({
  dataset_slug: z.string(),
  dataset_version: z.number(),
  dataset_checksum: z.string(),
  expected_columns: z.array(z.string()),
  expected_rows: z.array(z.array(z.union([z.string(), z.number(), z.null()]))),
  order_matters: z.boolean(),
  column_match: z.enum(["names", "position"]),
  allow_extra_columns: z.boolean(),
  numeric_tolerance: z.coerce.number(),
  case_sensitive: z.boolean(),
  ignore_duplicates: z.boolean(),
});

export async function submitSqlChallengeAction(raw: z.input<typeof input>): Promise<SubmitChallengeResult> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, kind: "not_counted", title: "Couldn't submit", message: "That submission wasn't valid." };
  const { exerciseId, sql, requestId, pathSlug } = parsed.data;

  const viewer = await getViewer();
  if (!viewer) return { ok: false, kind: "not_counted", title: "Session expired", message: "Please sign in again. Your query is still in the editor." };
  // Grading runs a sandbox on the server, so repeated submissions are limited per learner
  // (shared across server instances) before any work is done.
  const r = await checkRateLimit("sqlGradeUser", viewer.id);
  if (!r.ok) return { ok: false, kind: "not_counted", title: "Slow down", message: `You’re submitting very quickly. Wait ${r.retryAfterSeconds || 30} seconds, then submit again. Your query is still in the editor.` };
  if (inFlight.has(viewer.id)) return { ok: false, kind: "not_counted", title: "Already checking", message: "Your previous submission is still being checked." };
  inFlight.add(viewer.id);

  const supabase = await createClient();
  const record = async (r: { status: "success" | "error" | "rejected"; passed: boolean; code: string; durationMs: number | null; meta: Record<string, unknown> }) => {
    const issuedAt = nowSeconds();
    const meta = JSON.stringify(r.meta);
    const { data, error } = await supabase.rpc("record_sql_attempt", {
      p_exercise_id: exerciseId, p_request_id: requestId, p_sql: sql.slice(0, SQL_LIMITS.maxQueryLength), p_status: r.status, p_passed: r.passed,
      p_feedback_code: r.code, p_meta: meta, p_duration_ms: r.durationMs, p_issued_at: issuedAt,
      p_signature: signAttempt({ exerciseId, userId: viewer.id, requestId, issuedAt, passed: r.passed, status: r.status, feedbackCode: r.code, durationMs: r.durationMs, sql: sql.slice(0, SQL_LIMITS.maxQueryLength), meta }),
    });
    if (error) throw error;
    return data as { attempt_number: number; lesson_completed: boolean; challenge_passed: boolean };
  };

  try {
    // 1. Statement policy (a rejected statement is a recorded attempt with guidance).
    const policy = checkSqlPolicy(sql);
    if (!policy.ok) {
      const rec = await record({ status: "rejected", passed: false, code: "rejected", durationMs: null, meta: { reason: policy.code } });
      return { ok: true, passed: false, kind: "rejected", code: "rejected", title: "Query not allowed", message: policy.message, attemptNumber: rec.attempt_number, lessonCompleted: rec.lesson_completed, challengePassed: rec.challenge_passed };
    }

    // 2. Protected definition (signed; the database enforces access and limits).
    const issuedAt = nowSeconds();
    const keyRes = await supabase.rpc("get_sql_challenge_key", { p_exercise_id: exerciseId, p_issued_at: issuedAt, p_signature: signKeyRequest(exerciseId, viewer.id, issuedAt) });
    if (keyRes.error) {
      const known = dbMessage(keyRes.error.message);
      if (!known) logEvent("error", "sql.key_request_failed", { exerciseId, code: keyRes.error.code });
      return { ok: false, kind: "not_counted", title: "Couldn't check your query", message: known ?? "Grading is temporarily unavailable. Your query wasn't counted; please try again." };
    }
    const key = keySchema.safeParse(keyRes.data);
    if (!key.success) {
      logEvent("error", "sql.invalid_challenge_definition", { exerciseId });
      return { ok: false, kind: "not_counted", title: "Challenge unavailable", message: "This challenge can't be checked right now. Your query wasn't counted." };
    }

    // 3. Dataset version check.
    const dataset = DATASET_SQL[`${key.data.dataset_slug}@${key.data.dataset_version}`];
    if (!dataset || dataset.checksum !== key.data.dataset_checksum) {
      logEvent("error", "sql.dataset_version_mismatch", { exerciseId, dataset: `${key.data.dataset_slug}@${key.data.dataset_version}` });
      return { ok: false, kind: "not_counted", title: "Dataset unavailable", message: "This challenge's dataset version isn't available. Your query wasn't counted." };
    }

    // 4. Execute in the sandbox.
    const exec = await executeSandboxed(dataset.sql, policy.sql);
    if (!exec.ok && exec.kind === "timeout") {
      return { ok: false, kind: "not_counted", title: TIMEOUT_ERROR.title, message: `${TIMEOUT_ERROR.message} This wasn't counted as an attempt.` };
    }
    if (!exec.ok && exec.kind === "unavailable") {
      logEvent("error", "sql.sandbox_unavailable", { exerciseId, detail: exec.message });
      return { ok: false, kind: "not_counted", title: "Grading unavailable", message: "We couldn't run your query right now. It wasn't counted; please try again." };
    }
    if (!exec.ok) {
      const err = friendlySqlError(exec.message);
      const rec = await record({ status: "error", passed: false, code: err.code, durationMs: null, meta: {} });
      return { ok: true, passed: false, kind: "sql_error", code: err.code, title: err.title, message: err.message, attemptNumber: rec.attempt_number, lessonCompleted: rec.lesson_completed, challengePassed: rec.challenge_passed };
    }

    // 5. Compare with the protected expected result.
    const outcome = exec.truncated
      ? { passed: false, code: "too_many_rows" as const, message: `Your query returned more than ${SQL_LIMITS.maxGradingRows.toLocaleString("en-GB")} rows, far more than the expected result. Check your JOIN conditions and filters.` }
      : compareResults(
          { columns: exec.columns, rows: exec.rows },
          { columns: key.data.expected_columns, rows: key.data.expected_rows },
          {
            orderMatters: key.data.order_matters, columnMatch: key.data.column_match, allowExtraColumns: key.data.allow_extra_columns,
            numericTolerance: key.data.numeric_tolerance, caseSensitive: key.data.case_sensitive, ignoreDuplicates: key.data.ignore_duplicates,
          },
        );
    const rec = await record({
      status: "success", passed: outcome.passed, code: outcome.code, durationMs: exec.durationMs,
      meta: { columns: exec.columns.slice(0, 20), row_count: exec.rows.length, truncated: exec.truncated },
    });
    revalidatePath(routes.learnPath(pathSlug), "layout");
    revalidatePath(routes.dashboard);
    return {
      ok: true, passed: outcome.passed, kind: "result", code: outcome.code,
      title: outcome.passed ? "Challenge passed" : "Not quite", message: outcome.message,
      attemptNumber: rec.attempt_number, lessonCompleted: rec.lesson_completed, challengePassed: rec.challenge_passed,
      summary: { columns: exec.columns, rowCount: exec.rows.length },
    };
  } catch (error) {
    if (error instanceof GradingNotConfiguredError) {
      logEvent("error", "sql.SQL_GRADER_SECRET_missing");
      return { ok: false, kind: "not_counted", title: "Grading unavailable", message: "Challenge grading isn't configured on this server yet. Your query wasn't counted." };
    }
    const message = error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "";
    const known = dbMessage(message);
    if (!known) logEvent("error", "sql.grading_failed", { exerciseId, message: message.slice(0, 120) });
    return { ok: false, kind: "not_counted", title: "Couldn't check your query", message: known ?? "Something went wrong while checking your query. It wasn't counted; please try again." };
  } finally {
    inFlight.delete(viewer.id);
  }
}

/** Records that the learner revealed a hint (usage only; never affects grading). */
export async function revealHintAction(hintId: string): Promise<{ ok: boolean }> {
  if (!z.uuid().safeParse(hintId).success) return { ok: false };
  const viewer = await getViewer();
  if (!viewer) return { ok: false };
  const supabase = await createClient();
  const { error } = await supabase.from("exercise_hint_reveals").insert({ user_id: viewer.id, hint_id: hintId });
  return { ok: !error || error.code === "23505" };
}

/** The model solution, when the challenge allows it and the learner has passed. */
export async function getSolutionAction(exerciseId: string): Promise<{ ok: true; sql: string } | { ok: false; message: string }> {
  if (!z.uuid().safeParse(exerciseId).success) return { ok: false, message: "Invalid request." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_sql_challenge_solution", { p_exercise_id: exerciseId });
  if (error || !data) return { ok: false, message: "The model solution isn't available for this challenge yet." };
  return { ok: true, sql: data };
}
