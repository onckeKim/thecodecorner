import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { getEnforcePrerequisites, getPathOutline, getPathSlugById, DataAccessError } from "@/server/curriculum/service";
import type { CompleteLessonResult, Enrolment, LessonRecord, PathOutline, PathProgress, Viewer } from "@/types/domain";

import { computePathProgress } from "./compute";

/**
 * Progress service: enrolments and lesson/course/path progress for the *current* user.
 *
 * Every query is scoped to the authenticated user's id (from the server session, never
 * from the URL or the client) and is also restricted by Row Level Security. Writes go
 * through the database functions start_lesson / complete_lesson, which validate
 * enrolment, visibility and prerequisite locks.
 */

export const getEnrolments = cache(async (userId: string): Promise<Enrolment[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("enrolments")
    .select("id, path_id, status, enrolled_at, completed_at")
    .eq("user_id", userId)
    .order("enrolled_at");
  if (error) throw new DataAccessError("your enrolments", error);
  return (data ?? []).map((e) => ({
    id: e.id,
    pathId: e.path_id,
    status: e.status,
    enrolledAt: e.enrolled_at,
    completedAt: e.completed_at,
  }));
});

export async function getEnrolment(userId: string, pathId: string): Promise<Enrolment | null> {
  const all = await getEnrolments(userId);
  return all.find((e) => e.pathId === pathId && e.status !== "withdrawn") ?? null;
}

/** All of the learner's lesson progress rows (one query), keyed by lesson id. */
export const getLessonRecords = cache(async (userId: string): Promise<Map<string, LessonRecord>> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("lesson_progress")
    .select("lesson_id, status, started_at, last_viewed_at, completed_at")
    .eq("user_id", userId);
  if (error) throw new DataAccessError("your progress", error);
  return new Map(
    (data ?? []).map((r) => [
      r.lesson_id,
      { status: r.status, startedAt: r.started_at, lastViewedAt: r.last_viewed_at, completedAt: r.completed_at },
    ]),
  );
});

/** When each of the learner's courses was completed (from course_progress). */
export const getCourseCompletionTimes = cache(async (userId: string): Promise<Map<string, string | null>> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("course_progress")
    .select("course_id, status, completed_at")
    .eq("user_id", userId)
    .eq("status", "completed");
  if (error) throw new DataAccessError("your course progress", error);
  return new Map((data ?? []).map((r) => [r.course_id, r.completed_at]));
});

export async function getPathProgress(viewer: Viewer, path: PathOutline): Promise<PathProgress> {
  const [records, enforce] = await Promise.all([getLessonRecords(viewer.id), getEnforcePrerequisites()]);
  return computePathProgress(path, records, { enforcePrerequisites: enforce, bypassLocks: viewer.isAdmin });
}

export type EnrolledPath = { path: PathOutline; enrolment: Enrolment; progress: PathProgress };

export async function getEnrolledPaths(viewer: Viewer, pathSlugsById: Map<string, string>): Promise<EnrolledPath[]> {
  const enrolments = (await getEnrolments(viewer.id)).filter((e) => e.status !== "withdrawn");
  const results = await Promise.all(
    enrolments.map(async (enrolment) => {
      const slug = pathSlugsById.get(enrolment.pathId);
      const path = slug ? await getPathOutline(slug) : null;
      if (!path) return null;
      return { path, enrolment, progress: await getPathProgress(viewer, path) };
    }),
  );
  return results.filter((r): r is EnrolledPath => r !== null);
}

export type PrimaryEnrolment =
  | { kind: "ok"; enrolment: Enrolment; pathSlug: string; recovered: boolean }
  | { kind: "missing"; reason: "not_onboarded" | "no_default_path" | "withdrawn" | "recovery_failed" };

/**
 * The learner's main enrolment (the default path, e.g. Data Analyst, when enrolled; else
 * the earliest active one). If an onboarded learner is unexpectedly missing it, it is
 * restored through the trusted, idempotent database function ensure_default_enrolment().
 */
export async function getPrimaryEnrolment(viewer: Viewer): Promise<PrimaryEnrolment> {
  const supabase = await createClient();
  const [enrolments, setting] = await Promise.all([
    getEnrolments(viewer.id),
    supabase.from("platform_settings").select("value").eq("key", "default_learning_path").maybeSingle(),
  ]);
  const defaultSlug = typeof setting.data?.value === "string" ? setting.data.value : null;
  const active = enrolments.filter((e) => e.status !== "withdrawn");

  const withSlugs = await Promise.all(active.map(async (e) => ({ e, slug: await getPathSlugById(e.pathId) })));
  const visible = withSlugs.filter((x): x is { e: Enrolment; slug: string } => !!x.slug);
  const chosen = visible.find((x) => x.slug === defaultSlug) ?? visible[0];
  if (chosen) return { kind: "ok", enrolment: chosen.e, pathSlug: chosen.slug, recovered: false };

  if (!viewer.onboardingCompleted) return { kind: "missing", reason: "not_onboarded" };

  // Recovery: never duplicates; never re-activates a withdrawn enrolment.
  const { data, error } = await supabase.rpc("ensure_default_enrolment");
  if (error) {
    console.error("[progress] enrolment recovery failed", { code: error.code });
    return { kind: "missing", reason: "recovery_failed" };
  }
  const result = (data ?? {}) as { enrolment_id?: string | null; status?: string | null; path_slug?: string | null; created?: boolean };
  if (!result.enrolment_id || !result.path_slug) return { kind: "missing", reason: "no_default_path" };
  if (result.status === "withdrawn") return { kind: "missing", reason: "withdrawn" };

  // Read the restored row directly (getEnrolments is memoised for this request).
  const { data: row } = await supabase
    .from("enrolments")
    .select("id, path_id, status, enrolled_at, completed_at")
    .eq("id", result.enrolment_id)
    .maybeSingle();
  if (!row) return { kind: "missing", reason: "recovery_failed" };
  return {
    kind: "ok",
    enrolment: { id: row.id, pathId: row.path_id, status: row.status, enrolledAt: row.enrolled_at, completedAt: row.completed_at },
    pathSlug: result.path_slug,
    recovered: !!result.created,
  };
}

/** Records that the learner opened a lesson. Errors are non-fatal for page rendering. */
export async function recordLessonVisit(lessonId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_lesson", { p_lesson_id: lessonId });
  if (error) return null;
  return data;
}

export class ProgressError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProgressError";
  }
}

export async function completeLesson(lessonId: string): Promise<CompleteLessonResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("complete_lesson", { p_lesson_id: lessonId });
  if (error) {
    // Messages raised by the database function are written for learners.
    const known = ["not enrolled", "locked", "not found", "Not authenticated"].some((k) => error.message.includes(k));
    throw new ProgressError(known ? error.message : "Something went wrong while saving your progress.");
  }
  return parseCompleteResult(data);
}

function parseCompleteResult(raw: unknown): CompleteLessonResult {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
  const achievements = Array.isArray(obj.new_achievements) ? obj.new_achievements : [];
  return {
    alreadyCompleted: obj.already_completed === true,
    xpAwarded: num(obj.xp_awarded),
    currentStreak: num(obj.current_streak),
    courseCompleted: obj.course_completed === true,
    coursePercent: num(obj.course_percent),
    newAchievements: achievements
      .filter((a): a is Record<string, unknown> => !!a && typeof a === "object")
      .map((a) => ({ slug: String(a.slug ?? ""), title: String(a.title ?? ""), xpReward: num(a.xp_reward) })),
  };
}
