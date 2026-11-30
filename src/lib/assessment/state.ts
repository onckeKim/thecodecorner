import type { AssessmentType, AttemptStatus } from "@/types/database";

/**
 * Pure assessment-state logic shared by the lesson page, course page, results page and
 * dashboard. Scoring itself happens only in the database (submit_assessment_attempt);
 * this module just interprets stored attempts. Unit-tested in tests/unit/assessment.test.mts.
 */

export type AttemptSummary = {
  id: string;
  attemptNumber: number;
  status: AttemptStatus;
  percent: number | null;
  passed: boolean | null;
  pointsEarned: number | null;
  pointsAvailable: number | null;
  startedAt: string;
  expiresAt: string | null;
  submittedAt: string | null;
  submissionReason: "learner" | "time_limit" | null;
};

export type AssessmentStateKind = "not_started" | "in_progress" | "passed" | "retry_available" | "attempts_exhausted";

export type AssessmentState = {
  kind: AssessmentStateKind;
  /** Every attempt counts, including in-progress and expired ones. */
  attemptsUsed: number;
  /** Null = unlimited. */
  attemptsRemaining: number | null;
  /** Highest submitted percentage (null before any submission). */
  bestPercent: number | null;
  /** True once any attempt has passed; later lower scores never undo it. */
  passed: boolean;
  /** The attempt to resume (in progress and not past its time limit). */
  activeAttempt: AttemptSummary | null;
  /** Submitted attempts, newest first. */
  history: AttemptSummary[];
  /** Whether a new attempt (or a resume) is possible now. */
  canStart: boolean;
};

export const STATE_LABELS: Record<AssessmentStateKind, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  passed: "Passed",
  retry_available: "Retry available",
  attempts_exhausted: "Attempts used up",
};

export const ASSESSMENT_TYPE_LABELS: Record<AssessmentType, string> = {
  quiz: "Quiz",
  knowledge_check: "Knowledge check",
  module_assessment: "Module assessment",
  course_assessment: "Course assessment",
};

export function assessmentState(maxAttempts: number | null, attempts: readonly AttemptSummary[], now: Date = new Date()): AssessmentState {
  const history = attempts
    .filter((a) => a.status === "submitted")
    .sort((a, b) => b.attemptNumber - a.attemptNumber);
  const activeAttempt =
    attempts.find((a) => a.status === "in_progress" && (!a.expiresAt || new Date(a.expiresAt).getTime() > now.getTime())) ?? null;
  const attemptsUsed = attempts.length;
  const attemptsRemaining = maxAttempts == null ? null : Math.max(0, maxAttempts - attemptsUsed);
  const percents = history.map((a) => a.percent).filter((p): p is number => p != null);
  const bestPercent = percents.length ? Math.max(...percents) : null;
  const passed = history.some((a) => a.passed);
  const canStartNew = attemptsRemaining == null || attemptsRemaining > 0;

  let kind: AssessmentStateKind;
  if (activeAttempt) kind = "in_progress";
  else if (passed) kind = "passed";
  else if (!history.length && !attemptsUsed) kind = "not_started";
  else if (!canStartNew) kind = "attempts_exhausted";
  else kind = "retry_available";

  return { kind, attemptsUsed, attemptsRemaining, bestPercent, passed, activeAttempt, history, canStart: !!activeAttempt || canStartNew };
}

/**
 * Formats a stored percentage (2 dp) without rounding it further, so the number shown is
 * exactly the one that decided pass/fail: 70 → "70%", 66.67 → "66.67%", 69.5 → "69.5%".
 */
export function formatPercent(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "–";
  return `${Number(value.toFixed(2))}%`;
}

/** Remaining whole seconds until expiry, from server time (clock-offset corrected). */
export function secondsRemaining(expiresAt: string, serverNow: string, loadedAt: number, nowMs: number): number {
  const offset = new Date(serverNow).getTime() - loadedAt;
  return Math.max(0, Math.floor((new Date(expiresAt).getTime() - (nowMs + offset)) / 1000));
}

export function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatDuration(seconds: number | null): string | null {
  if (!seconds) return null;
  const minutes = Math.round(seconds / 60);
  return minutes >= 1 ? `${minutes} min` : `${seconds} s`;
}
