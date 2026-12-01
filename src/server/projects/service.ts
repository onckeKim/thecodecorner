import "server-only";

import { cache } from "react";

import { projectState, type ProjectStateResult, type SubmissionSnapshot } from "@/lib/projects/state";
import { routes } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";
import { DataAccessError, getLessonResources, getPathOutline, getPathSlugById } from "@/server/curriculum/service";
import { getEnrolment, getPathProgress } from "@/server/progress/service";
import type { ProjectEvent } from "@/server/progress/insights";
import type { DifficultyLevel, Json, ProjectType, SubmissionStatus } from "@/types/database";
import type { LessonResource, PathOutline, PathProgress, Viewer } from "@/types/domain";

/**
 * Project service (read side). Everything here is read with the learner's own session, so
 * RLS decides what is visible: published projects and their requirements/deliverables/rubric,
 * the learner's own submissions, files and scores. Reviewer guides are admin-only and never
 * read here. All writes go through the workflow functions (see ./actions.ts).
 */

export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  excel: "Excel",
  power_bi: "Power BI",
  sql: "SQL",
  python: "Python",
  data_engineering: "Data engineering",
  web_development: "Web development",
  cybersecurity: "Cybersecurity",
  cloud: "Cloud",
  ai: "AI",
};

export type ProjectLocation = { pathSlug: string; courseSlug: string; moduleSlug: string; lessonSlug: string; courseTitle: string; lessonId: string; href: string };

export type ProjectListItem = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  type: ProjectType;
  level: DifficultyLevel | null;
  estimatedHours: number | null;
  estimatedHoursMax: number | null;
  required: boolean;
  location: ProjectLocation | null;
  lockedReason: string | null;
  status: ProjectStateResult;
};

export type Requirement = { id: string; section: string; title: string; description: string | null; required: boolean; criterionId: string | null };
export type Deliverable = { id: string; key: string; title: string; description: string | null; required: boolean; extensions: string[]; maxSizeBytes: number; maxFiles: number };
export type RubricCriterion = { id: string; title: string; description: string | null; maxPoints: number; minPoints: number | null };
export type DictionaryEntry = { file: string; column: string; type: string; description: string };

export type SubmissionFile = {
  id: string;
  deliverableId: string;
  name: string;
  extension: string;
  sizeBytes: number | null;
  declaredSize: number;
  uploaded: boolean;
  uploadedAt: string | null;
  scanStatus: string;
};
export type ReviewScore = { criterionId: string | null; title: string; points: number; maxPoints: number; feedback: string | null };
export type ReviewCheck = { requirementId: string | null; title: string; met: boolean };
export type CriticalRequirement = { id: string; title: string; description: string | null };
export type Submission = SubmissionSnapshot & {
  notes: string | null;
  insightSummary: string | null;
  recommendations: string | null;
  datasetVersion: string | null;
  declarationAcceptedAt: string | null;
  reflection: string | null;
  feedback: string | null;
  strengths: string | null;
  improvements: string | null;
  nextSteps: string | null;
  pointsAwarded: number | null;
  pointsAvailable: number | null;
  updatedAt: string;
  files: SubmissionFile[];
  scores: ReviewScore[];
  checks: ReviewCheck[];
};

export type ProjectDetail = ProjectListItem & {
  pathId: string;
  brief: Json;
  objectives: string[];
  dictionary: DictionaryEntry[];
  insightPrompt: string | null;
  insightRequired: boolean;
  insightMinChars: number;
  recommendations: { prompt: string | null; required: boolean; minChars: number } | null;
  declarationText: string | null;
  datasetVersion: string | null;
  criticalRequirements: CriticalRequirement[];
  passMark: number;
  maxSubmissions: number | null;
  portfolioEligible: boolean;
  requirements: Requirement[];
  deliverables: Deliverable[];
  rubric: RubricCriterion[];
  resources: LessonResource[];
  submissions: Submission[];
};

const PROJECT_COLUMNS =
  "id, path_id, lesson_id, slug, title, summary, project_type, level, estimated_hours, estimated_hours_max, required_for_completion, max_submissions, sort_order";

type ProjectRowLite = {
  id: string; path_id: string; lesson_id: string | null; slug: string; title: string; summary: string | null; project_type: ProjectType;
  level: DifficultyLevel | null; estimated_hours: number | null; estimated_hours_max: number | null; required_for_completion: boolean; max_submissions: number | null;
};

type SubmissionRowLite = {
  id: string; project_id: string; status: SubmissionStatus; submission_number: number | null; submitted_at: string | null;
  reviewed_at: string | null; score_percent: number | string | null; created_at: string;
};

const toSnapshot = (s: SubmissionRowLite): SubmissionSnapshot => ({
  id: s.id,
  status: s.status,
  submissionNumber: s.submission_number,
  submittedAt: s.submitted_at,
  reviewedAt: s.reviewed_at,
  scorePercent: s.score_percent == null ? null : Number(s.score_percent),
  createdAt: s.created_at,
});

/** Locates a project's lesson in the learner's path and works out whether they can open it. */
function placeProject(
  p: Pick<ProjectRowLite, "lesson_id">,
  ctx: { path: PathOutline; progress: PathProgress; canStudy: boolean },
): { location: ProjectLocation | null; accessible: boolean; lockedReason: string | null } {
  for (const course of ctx.path.courses)
    for (const mod of course.modules)
      for (const lesson of mod.lessons)
        if (lesson.id === p.lesson_id) {
          const location = {
            pathSlug: ctx.path.slug, courseSlug: course.slug, moduleSlug: mod.slug, lessonSlug: lesson.slug, courseTitle: course.title, lessonId: lesson.id,
            href: routes.lesson(ctx.path.slug, course.slug, mod.slug, lesson.slug),
          };
          if (!ctx.canStudy) return { location, accessible: false, lockedReason: `Enrol in ${ctx.path.title} to start this project.` };
          const state = ctx.progress.lessons[lesson.id];
          if (state?.locked) {
            const blocked = ctx.progress.courses[course.id]?.blockedBy ?? [];
            const reason = ctx.progress.courses[course.id]?.locked && blocked.length
              ? `Complete ${blocked.join(" and ")} to unlock this project.`
              : `Complete the earlier lessons in ${course.title} to unlock this project.`;
            return { location, accessible: false, lockedReason: reason };
          }
          return { location, accessible: true, lockedReason: null };
        }
  return { location: null, accessible: false, lockedReason: "This project isn’t available yet." };
}

const pathContext = cache(async (viewer: Viewer, pathId: string) => {
  const slug = await getPathSlugById(pathId);
  const path = slug ? await getPathOutline(slug) : null;
  if (!path) return null;
  const [enrolment, progress] = await Promise.all([getEnrolment(viewer.id, path.id), getPathProgress(viewer, path)]);
  return { path, progress, canStudy: !!enrolment || viewer.isAdmin };
});

async function ownSubmissions(userId: string, projectIds: string[]): Promise<SubmissionRowLite[]> {
  if (!projectIds.length) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_submissions")
    .select("id, project_id, status, submission_number, submitted_at, reviewed_at, score_percent, created_at")
    .eq("user_id", userId)
    .in("project_id", projectIds)
    .neq("status", "withdrawn");
  if (error) throw new DataAccessError("your project submissions", error);
  return data ?? [];
}

async function buildItems(viewer: Viewer, rows: ProjectRowLite[]): Promise<ProjectListItem[]> {
  const subs = await ownSubmissions(viewer.id, rows.map((r) => r.id));
  const items: ProjectListItem[] = [];
  for (const p of rows) {
    const ctx = await pathContext(viewer, p.path_id);
    const placed = ctx ? placeProject(p, ctx) : { location: null, accessible: false, lockedReason: "This project isn’t available yet." };
    const status = projectState({
      accessible: placed.accessible,
      maxSubmissions: p.max_submissions,
      submissions: subs.filter((s) => s.project_id === p.id).map(toSnapshot),
    });
    items.push({
      id: p.id, slug: p.slug, title: p.title, summary: p.summary, type: p.project_type, level: p.level, estimatedHours: p.estimated_hours, estimatedHoursMax: p.estimated_hours_max,
      required: p.required_for_completion, location: placed.location, lockedReason: status.state === "locked" ? placed.lockedReason : null, status,
    });
  }
  return items;
}

/** All published projects with the viewer's state, in curriculum order. */
export const listProjectsForViewer = cache(async (viewer: Viewer): Promise<ProjectListItem[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("projects").select(PROJECT_COLUMNS).eq("status", "published").order("sort_order");
  if (error) throw new DataAccessError("projects", error);
  return buildItems(viewer, (data ?? []) as ProjectRowLite[]);
});

/** Projects attached to a lesson (the lesson page shows a project card). */
export const getLessonProjects = cache(async (viewer: Viewer, lessonId: string): Promise<ProjectListItem[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("projects").select(PROJECT_COLUMNS).eq("status", "published").eq("lesson_id", lessonId).order("sort_order");
  if (error) throw new DataAccessError("the lesson project", error);
  return buildItems(viewer, (data ?? []) as ProjectRowLite[]);
});

/** Short status notes for project lessons in the course contents ("Under review", …). */
export async function getProjectLabels(viewer: Viewer, lessonIds: string[]): Promise<Record<string, string>> {
  if (!lessonIds.length) return {};
  const supabase = await createClient();
  const { data, error } = await supabase.from("projects").select(PROJECT_COLUMNS).eq("status", "published").in("lesson_id", lessonIds);
  if (error) return {};
  const items = await buildItems(viewer, (data ?? []) as ProjectRowLite[]);
  const NOTE: Partial<Record<ProjectListItem["status"]["state"], string>> = {
    draft: "Draft", submitted: "Submitted", under_review: "Under review", changes_requested: "Changes requested", not_passed: "Not passed", passed: "Passed",
  };
  const out: Record<string, string> = {};
  for (const i of items) if (i.location && NOTE[i.status.state]) out[i.location.lessonId] = `Project: ${NOTE[i.status.state]}`;
  return out;
}

const asStrings = (v: Json): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const asDictionary = (v: Json): DictionaryEntry[] =>
  Array.isArray(v)
    ? v.flatMap((x) =>
        x && typeof x === "object" && !Array.isArray(x) && typeof x.column === "string"
          ? [{ file: String(x.file ?? ""), column: x.column, type: String(x.type ?? ""), description: String(x.description ?? "") }]
          : [],
      )
    : [];

/** The full project page: content, rules, resources and the viewer's own submissions. */
export const getProjectDetail = cache(async (viewer: Viewer, slug: string): Promise<ProjectDetail | null> => {
  const supabase = await createClient();
  const { data: p, error } = await supabase
    .from("projects")
    .select(`${PROJECT_COLUMNS}, brief, learning_objectives, data_dictionary, insight_prompt, insight_required, insight_min_chars, pass_mark_percent, portfolio_eligible, recommendations_prompt, recommendations_required, recommendations_min_chars, declaration_text, dataset_version`)
    .eq("slug", slug)
    .eq("status", "published")
    .order("sort_order")
    .limit(1)
    .maybeSingle();
  if (error) throw new DataAccessError("the project", error);
  if (!p) return null;

  const [items, reqs, dels, crit, subs, critical] = await Promise.all([
    buildItems(viewer, [p as ProjectRowLite]),
    supabase.from("project_requirements").select("id, section, title, description, is_required, criterion_id, sort_order").eq("project_id", p.id).order("sort_order"),
    supabase.from("project_deliverables").select("id, key, title, description, is_required, allowed_extensions, max_size_bytes, max_files, sort_order").eq("project_id", p.id).order("sort_order"),
    supabase.from("project_rubric_criteria").select("id, title, description, max_points, min_points, sort_order").eq("project_id", p.id).order("sort_order"),
    supabase
      .from("project_submissions")
      .select("id, project_id, status, submission_number, submitted_at, reviewed_at, score_percent, created_at, updated_at, notes, insight_summary, recommendations, dataset_version, declaration_accepted_at, reflection, feedback, strengths, improvements, next_steps, points_awarded, points_available")
      .eq("user_id", viewer.id)
      .eq("project_id", p.id)
      .neq("status", "withdrawn")
      .order("created_at", { ascending: false }),
    supabase.from("project_critical_requirements").select("id, title, description, sort_order").eq("project_id", p.id).order("sort_order"),
  ]);
  const item = items[0];
  if (!item) return null;
  for (const [label, r] of [["requirements", reqs], ["deliverables", dels], ["rubric", crit], ["submissions", subs], ["critical requirements", critical]] as const) {
    if (r.error) throw new DataAccessError(`the project ${label}`, r.error);
  }
  const subRows = subs.data ?? [];
  const ids = subRows.map((s) => s.id);
  const [files, scores, checks] = ids.length
    ? await Promise.all([
        supabase.from("project_submission_files").select("id, submission_id, deliverable_id, original_filename, extension, size_bytes, declared_size, upload_status, uploaded_at, scan_status, created_at").in("submission_id", ids).order("created_at"),
        supabase.from("project_review_scores").select("submission_id, criterion_id, criterion_title, points, max_points, feedback, sort_order").in("submission_id", ids).order("sort_order"),
        supabase.from("project_review_checks").select("submission_id, requirement_id, requirement_title, met, sort_order").in("submission_id", ids).order("sort_order"),
      ])
    : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
  if (files.error) throw new DataAccessError("your submitted files", files.error);
  if (checks.error) throw new DataAccessError("your review checks", checks.error);
  if (scores.error) throw new DataAccessError("your review scores", scores.error);

  const resources = item.location && item.status.state !== "locked" ? await getLessonResources(item.location.lessonId) : [];

  return {
    ...item,
    pathId: p.path_id,
    brief: p.brief,
    objectives: asStrings(p.learning_objectives),
    dictionary: asDictionary(p.data_dictionary),
    insightPrompt: p.insight_prompt,
    insightRequired: p.insight_required,
    insightMinChars: p.insight_min_chars,
    recommendations: p.recommendations_required || p.recommendations_prompt
      ? { prompt: p.recommendations_prompt, required: p.recommendations_required, minChars: p.recommendations_min_chars }
      : null,
    declarationText: p.declaration_text,
    datasetVersion: p.dataset_version,
    criticalRequirements: (critical.data ?? []).map((c) => ({ id: c.id, title: c.title, description: c.description })),
    passMark: p.pass_mark_percent,
    maxSubmissions: p.max_submissions,
    portfolioEligible: p.portfolio_eligible,
    requirements: (reqs.data ?? []).map((r) => ({ id: r.id, section: r.section, title: r.title, description: r.description, required: r.is_required, criterionId: r.criterion_id })),
    deliverables: (dels.data ?? []).map((d) => ({
      id: d.id, key: d.key, title: d.title, description: d.description, required: d.is_required, extensions: d.allowed_extensions, maxSizeBytes: Number(d.max_size_bytes), maxFiles: d.max_files,
    })),
    rubric: (crit.data ?? []).map((c) => ({ id: c.id, title: c.title, description: c.description, maxPoints: c.max_points, minPoints: c.min_points })),
    resources,
    submissions: subRows.map((s) => ({
      ...toSnapshot(s),
      notes: s.notes, insightSummary: s.insight_summary, recommendations: s.recommendations, datasetVersion: s.dataset_version,
      declarationAcceptedAt: s.declaration_accepted_at, reflection: s.reflection, feedback: s.feedback, strengths: s.strengths,
      improvements: s.improvements, nextSteps: s.next_steps, pointsAwarded: s.points_awarded, pointsAvailable: s.points_available, updatedAt: s.updated_at,
      files: (files.data ?? []).filter((f) => f.submission_id === s.id).map((f) => ({
        id: f.id, deliverableId: f.deliverable_id, name: f.original_filename, extension: f.extension, sizeBytes: f.size_bytes == null ? null : Number(f.size_bytes),
        declaredSize: Number(f.declared_size), uploaded: f.upload_status === "uploaded", uploadedAt: f.uploaded_at, scanStatus: f.scan_status,
      })),
      scores: (scores.data ?? []).filter((x) => x.submission_id === s.id).map((x) => ({ criterionId: x.criterion_id, title: x.criterion_title, points: x.points, maxPoints: x.max_points, feedback: x.feedback })),
      checks: (checks.data ?? []).filter((x) => x.submission_id === s.id).map((x) => ({ requirementId: x.requirement_id, title: x.requirement_title, met: x.met })),
    })),
  };
});

/**
 * Project events for recent activity: when the learner first started each project (their
 * first draft), and each submitted version (submitted, or its review outcome). Derived from
 * stored rows, so reloading a page never creates duplicate events.
 */
export const getProjectActivity = cache(async (userId: string): Promise<ProjectEvent[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_submissions")
    .select("id, project_id, status, submission_number, created_at, submitted_at, reviewed_at, projects!inner(title, lesson_id)")
    .eq("user_id", userId)
    .neq("status", "withdrawn")
    .order("created_at", { ascending: true })
    .limit(50);
  if (error) return [];
  const started = new Set<string>();
  const events: ProjectEvent[] = [];
  for (const s of data ?? []) {
    const project = s.projects as unknown as { title: string; lesson_id: string | null };
    if (!started.has(s.project_id)) {
      started.add(s.project_id);
      events.push({ submissionId: `start-${s.project_id}`, title: project.title, lessonId: project.lesson_id, status: "started", at: s.created_at });
    }
    if (s.submission_number === null || !s.submitted_at) continue;
    const at = s.reviewed_at && ["changes_requested", "passed", "not_passed"].includes(s.status) ? s.reviewed_at : s.submitted_at;
    events.push({ submissionId: s.id, title: project.title, lessonId: project.lesson_id, status: s.status as ProjectEvent["status"], at });
  }
  return events;
});
