/**
 * Project state: the single place that turns a learner's submissions for a project into
 * what the UI shows (status label, available actions, grouping on /projects). Pure, so it is
 * unit-tested and used identically by the projects list, the project page and the lesson page.
 * The database remains the authority for every transition; this only describes them.
 */
import type { SubmissionStatus } from "@/types/database";

export type ProjectState =
  | "locked"
  | "available"
  | "draft"
  | "submitted"
  | "under_review"
  | "changes_requested"
  | "not_passed"
  | "passed";

export type SubmissionSnapshot = {
  id: string;
  status: SubmissionStatus;
  submissionNumber: number | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  scorePercent: number | null;
  createdAt: string;
};

export type ProjectStateInput = {
  /** False when the learner can't work on it yet (not enrolled, prerequisites, unpublished). */
  accessible: boolean;
  maxSubmissions: number | null;
  submissions: SubmissionSnapshot[];
};

export type ProjectStateResult = {
  state: ProjectState;
  /** The open draft, if any. */
  draft: SubmissionSnapshot | null;
  /** The most recent submitted version (any outcome). */
  latest: SubmissionSnapshot | null;
  /** Submitted versions, newest first. Drafts don't count. */
  history: SubmissionSnapshot[];
  submissionsUsed: number;
  /** null = unlimited. */
  submissionsRemaining: number | null;
  /** Learner may start (or continue) a draft right now. */
  canWork: boolean;
  /** The project is finished for good without a pass (limit reached after not passed / changes). */
  closed: boolean;
};

const submitted = (s: SubmissionSnapshot) => s.submissionNumber !== null && s.status !== "draft";

export function projectState({ accessible, maxSubmissions, submissions }: ProjectStateInput): ProjectStateResult {
  const history = submissions.filter(submitted).sort((a, b) => (b.submissionNumber ?? 0) - (a.submissionNumber ?? 0));
  const draft = submissions.find((s) => s.status === "draft") ?? null;
  const latest = history[0] ?? null;
  const used = history.length;
  const remaining = maxSubmissions === null ? null : Math.max(0, maxSubmissions - used);
  const passed = history.some((s) => s.status === "passed");
  const waiting = latest && (latest.status === "submitted" || latest.status === "under_review");

  let state: ProjectState;
  if (passed) state = "passed";
  else if (!accessible) state = "locked";
  else if (draft) state = "draft";
  else if (waiting) state = latest.status as "submitted" | "under_review";
  else if (latest?.status === "changes_requested") state = "changes_requested";
  else if (latest?.status === "not_passed") state = "not_passed";
  else state = "available";

  const closed = !passed && !draft && !waiting && remaining === 0 && used > 0;
  const canWork = accessible && !passed && !waiting && (draft !== null || remaining === null || remaining > 0);
  return { state, draft, latest, history, submissionsUsed: used, submissionsRemaining: remaining, canWork, closed };
}

export const PROJECT_STATE_LABEL: Record<ProjectState, string> = {
  locked: "Locked",
  available: "Not started",
  draft: "Draft",
  submitted: "Submitted",
  under_review: "Under review",
  changes_requested: "Changes requested",
  not_passed: "Not passed",
  passed: "Passed",
};

export type Tone = "neutral" | "info" | "success" | "warning" | "error";
export const PROJECT_STATE_TONE: Record<ProjectState, Tone> = {
  locked: "neutral",
  available: "neutral",
  draft: "info",
  submitted: "info",
  under_review: "info",
  changes_requested: "warning",
  not_passed: "error",
  passed: "success",
};

/** Groups on the /projects page, in display order. */
export const PROJECT_GROUPS = [
  { key: "action", title: "Needs your attention", states: ["draft", "changes_requested", "not_passed"] },
  { key: "review", title: "Waiting for review", states: ["submitted", "under_review"] },
  { key: "available", title: "Available", states: ["available"] },
  { key: "passed", title: "Passed", states: ["passed"] },
  { key: "closed", title: "No submissions left", states: [] },
  { key: "locked", title: "Locked", states: ["locked"] },
] as const satisfies readonly { key: string; title: string; states: readonly ProjectState[] }[];

export function projectGroup(result: Pick<ProjectStateResult, "state" | "closed">): (typeof PROJECT_GROUPS)[number]["key"] {
  if (result.closed) return "closed";
  return PROJECT_GROUPS.find((g) => (g.states as readonly ProjectState[]).includes(result.state))!.key;
}

/** The main call to action for a project in its current state (null = nothing to do). */
export function primaryAction(r: ProjectStateResult): { label: string; kind: "start" | "continue" | "resubmit" | "view" } | null {
  if (r.state === "locked") return null;
  if (r.state === "draft") return { label: r.history.length ? "Continue resubmission" : "Continue draft", kind: "continue" };
  if (r.state === "available") return { label: "Start project", kind: "start" };
  if ((r.state === "changes_requested" || r.state === "not_passed") && r.canWork) return { label: "Start resubmission", kind: "resubmit" };
  return { label: "View submission", kind: "view" };
}
