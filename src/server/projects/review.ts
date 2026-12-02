import "server-only";

import { createClient } from "@/lib/supabase/server";
import { DataAccessError } from "@/server/curriculum/service";
import type { SubmissionStatus } from "@/types/database";

import type { CriticalRequirement, RubricCriterion, Submission } from "./service";

const BUCKET = "project-submissions";
/** Reviewers see up to this many characters of an uploaded .sql file inline (rest via download). */
const SQL_PREVIEW_CHARS = 60_000;

/**
 * Review service (read side). Only for reviewers: callers verify the viewer is an admin
 * (admin layout + assertAdmin) and RLS independently limits these reads to admins, so a
 * learner reaching this code would simply see nothing beyond their own rows.
 */

export type QueueItem = {
  id: string;
  submissionNumber: number;
  status: SubmissionStatus;
  submittedAt: string | null;
  reviewedAt: string | null;
  scorePercent: number | null;
  projectTitle: string;
  learnerName: string;
  reviewStartedByMe: boolean;
};

export type ReviewDetail = {
  submission: Submission & { userId: string; reviewStartedBy: string | null; reviewedBy: string | null };
  learnerName: string;
  learnerEmail: string | null;
  project: { id: string; slug: string; title: string; passMark: number; required: boolean; type: string };
  rubric: RubricCriterion[];
  criticalRequirements: CriticalRequirement[];
  datasetVersion: string | null;
  deliverables: Map<string, string>;
  /** Plain-text previews of uploaded text files (e.g. .sql), keyed by file id. Never executed. */
  textPreviews: Map<string, { text: string; truncated: boolean } | { error: string }>;
  guide: string | null;
  previous: Submission[];
};

const learnerNames = async (ids: string[]) => {
  if (!ids.length) return new Map<string, { name: string; email: string | null }>();
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id, display_name, email").in("id", ids);
  return new Map((data ?? []).map((p) => [p.id, { name: p.display_name, email: p.email ?? null }]));
};

export async function getReviewQueue(reviewerId: string): Promise<{ waiting: QueueItem[]; recent: QueueItem[] }> {
  const supabase = await createClient();
  const cols = "id, user_id, submission_number, status, submitted_at, reviewed_at, score_percent, review_started_by, projects!inner(title)";
  const [waiting, recent] = await Promise.all([
    supabase.from("project_submissions").select(cols).in("status", ["submitted", "under_review"]).order("submitted_at", { ascending: true }).limit(100),
    supabase.from("project_submissions").select(cols).in("status", ["passed", "changes_requested", "not_passed"]).order("reviewed_at", { ascending: false }).limit(20),
  ]);
  if (waiting.error) throw new DataAccessError("the review queue", waiting.error);
  if (recent.error) throw new DataAccessError("recent reviews", recent.error);
  const names = await learnerNames([...new Set([...(waiting.data ?? []), ...(recent.data ?? [])].map((r) => r.user_id))]);
  const map = (r: NonNullable<typeof waiting.data>[number]): QueueItem => ({
    id: r.id,
    submissionNumber: r.submission_number ?? 0,
    status: r.status,
    submittedAt: r.submitted_at,
    reviewedAt: r.reviewed_at,
    scorePercent: r.score_percent == null ? null : Number(r.score_percent),
    projectTitle: (r.projects as unknown as { title: string }).title,
    learnerName: names.get(r.user_id)?.name ?? "Learner",
    reviewStartedByMe: r.review_started_by === reviewerId,
  });
  return { waiting: (waiting.data ?? []).map(map), recent: (recent.data ?? []).map(map) };
}

const SUB_COLS =
  "id, user_id, project_id, status, submission_number, submitted_at, reviewed_at, score_percent, created_at, updated_at, notes, insight_summary, recommendations, dataset_version, declaration_accepted_at, reflection, feedback, strengths, improvements, next_steps, points_awarded, points_available, review_started_by, reviewed_by";

export async function getReviewDetail(submissionId: string): Promise<ReviewDetail | null> {
  const supabase = await createClient();
  const { data: s, error } = await supabase.from("project_submissions").select(SUB_COLS).eq("id", submissionId).maybeSingle();
  if (error) throw new DataAccessError("the submission", error);
  if (!s || s.submission_number === null) return null;

  const [project, rubric, dels, guide, previous, names] = await Promise.all([
    supabase.from("projects").select("id, slug, title, pass_mark_percent, required_for_completion, project_type, dataset_version").eq("id", s.project_id).maybeSingle(),
    supabase.from("project_rubric_criteria").select("id, title, description, max_points, min_points, sort_order").eq("project_id", s.project_id).order("sort_order"),
    supabase.from("project_deliverables").select("id, title").eq("project_id", s.project_id),
    supabase.from("project_review_guides").select("notes").eq("project_id", s.project_id).maybeSingle(),
    supabase.from("project_submissions").select(SUB_COLS).eq("project_id", s.project_id).eq("user_id", s.user_id).not("submission_number", "is", null).neq("id", s.id).order("submission_number", { ascending: false }),
    learnerNames([s.user_id]),
  ]);
  const critical = await supabase.from("project_critical_requirements").select("id, title, description, sort_order").eq("project_id", s.project_id).order("sort_order");
  if (project.error || !project.data) throw new DataAccessError("the project", project.error);
  const all = [s, ...(previous.data ?? [])];
  const ids = all.map((x) => x.id);
  const [files, scores, checks] = await Promise.all([
    supabase.from("project_submission_files").select("id, submission_id, deliverable_id, original_filename, extension, size_bytes, declared_size, upload_status, uploaded_at, scan_status").in("submission_id", ids).order("created_at"),
    supabase.from("project_review_scores").select("submission_id, criterion_id, criterion_title, points, max_points, feedback, sort_order").in("submission_id", ids).order("sort_order"),
    supabase.from("project_review_checks").select("submission_id, requirement_id, requirement_title, met, sort_order").in("submission_id", ids).order("sort_order"),
  ]);
  const toSubmission = (x: typeof s): Submission => ({
    id: x.id, status: x.status, submissionNumber: x.submission_number, submittedAt: x.submitted_at, reviewedAt: x.reviewed_at,
    scorePercent: x.score_percent == null ? null : Number(x.score_percent), createdAt: x.created_at, updatedAt: x.updated_at,
    notes: x.notes, insightSummary: x.insight_summary, recommendations: x.recommendations, datasetVersion: x.dataset_version,
    declarationAcceptedAt: x.declaration_accepted_at, reflection: x.reflection, feedback: x.feedback, strengths: x.strengths, improvements: x.improvements,
    nextSteps: x.next_steps, pointsAwarded: x.points_awarded, pointsAvailable: x.points_available,
    files: (files.data ?? []).filter((f) => f.submission_id === x.id && f.upload_status === "uploaded").map((f) => ({
      id: f.id, deliverableId: f.deliverable_id, name: f.original_filename, extension: f.extension, sizeBytes: f.size_bytes == null ? null : Number(f.size_bytes),
      declaredSize: Number(f.declared_size), uploaded: true, uploadedAt: f.uploaded_at, scanStatus: f.scan_status,
    })),
    scores: (scores.data ?? []).filter((c) => c.submission_id === x.id).map((c) => ({ criterionId: c.criterion_id, title: c.criterion_title, points: c.points, maxPoints: c.max_points, feedback: c.feedback })),
    checks: (checks.data ?? []).filter((c) => c.submission_id === x.id).map((c) => ({ requirementId: c.requirement_id, title: c.requirement_title, met: c.met })),
  });

  // Text previews (.sql): downloaded as the reviewer (storage policy applies), decoded as UTF-8
  // and rendered by React as escaped text. Nothing is ever executed.
  const textPreviews: ReviewDetail["textPreviews"] = new Map();
  const textFiles = (files.data ?? []).filter((f) => f.submission_id === s.id && f.upload_status === "uploaded" && f.extension === "sql");
  for (const f of textFiles) {
    const path = (await supabase.from("project_submission_files").select("storage_path").eq("id", f.id).maybeSingle()).data?.storage_path;
    const dl = path ? await supabase.storage.from(BUCKET).download(path) : null;
    if (!dl || dl.error || !dl.data) {
      textPreviews.set(f.id, { error: "The preview couldn’t be loaded. Download the file instead." });
      continue;
    }
    const text = new TextDecoder("utf-8", { fatal: false }).decode(await dl.data.arrayBuffer());
    textPreviews.set(f.id, { text: text.slice(0, SQL_PREVIEW_CHARS), truncated: text.length > SQL_PREVIEW_CHARS });
  }
  const learner = names.get(s.user_id);
  return {
    submission: { ...toSubmission(s), userId: s.user_id, reviewStartedBy: s.review_started_by, reviewedBy: s.reviewed_by },
    learnerName: learner?.name ?? "Learner",
    learnerEmail: learner?.email ?? null,
    project: { id: project.data.id, slug: project.data.slug, title: project.data.title, passMark: project.data.pass_mark_percent, required: project.data.required_for_completion, type: project.data.project_type },
    rubric: (rubric.data ?? []).map((c) => ({ id: c.id, title: c.title, description: c.description, maxPoints: c.max_points, minPoints: c.min_points })),
    criticalRequirements: (critical.data ?? []).map((c) => ({ id: c.id, title: c.title, description: c.description })),
    datasetVersion: project.data.dataset_version,
    textPreviews,
    deliverables: new Map((dels.data ?? []).map((d) => [d.id, d.title])),
    guide: guide.data?.notes ?? null,
    previous: (previous.data ?? []).map(toSubmission),
  };
}

export type ReviewListFilter = { status?: SubmissionStatus; kind?: "capstone" | "practical"; project?: string; page: number; pageSize: number };

/**
 * Paginated, filterable submission list for the review queue. Waiting work (submitted / under
 * review) is ordered oldest first; reviewed work newest first. Drafts are never listed.
 */
export async function getReviewList(reviewerId: string, f: ReviewListFilter): Promise<{ items: (QueueItem & { kind: string })[]; total: number }> {
  const supabase = await createClient();
  let q = supabase.from("project_submissions")
    .select("id, user_id, submission_number, status, submitted_at, reviewed_at, score_percent, review_started_by, project_id, projects!inner(title, kind)", { count: "exact" })
    .neq("status", "draft");
  const waiting = !f.status || f.status === "submitted" || f.status === "under_review";
  q = f.status ? q.eq("status", f.status) : q.in("status", ["submitted", "under_review"]);
  if (f.kind) q = q.eq("projects.kind", f.kind);
  if (f.project) q = q.eq("project_id", f.project);
  q = waiting ? q.order("submitted_at", { ascending: true }) : q.order("reviewed_at", { ascending: false, nullsFirst: false });
  const from = (f.page - 1) * f.pageSize;
  const { data, error, count } = await q.range(from, from + f.pageSize - 1);
  if (error) throw new DataAccessError("the review queue", error);
  const names = await learnerNames([...new Set((data ?? []).map((r) => r.user_id))]);
  return {
    total: count ?? 0,
    items: (data ?? []).map((r) => {
      const p = r.projects as unknown as { title: string; kind: string };
      return {
        id: r.id, submissionNumber: r.submission_number ?? 0, status: r.status, submittedAt: r.submitted_at, reviewedAt: r.reviewed_at,
        scorePercent: r.score_percent == null ? null : Number(r.score_percent), projectTitle: p.title, kind: p.kind,
        learnerName: names.get(r.user_id)?.name ?? "Learner", reviewStartedByMe: r.review_started_by === reviewerId,
      };
    }),
  };
}
