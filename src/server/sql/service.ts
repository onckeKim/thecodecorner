import "server-only";

import { cache } from "react";

import type { DatasetInfo, DatasetSchema } from "@/lib/sql/types";
import { createClient } from "@/lib/supabase/server";
import { DataAccessError } from "@/server/curriculum/service";
import type { DifficultyLevel } from "@/types/database";

/**
 * SQL learning service (read side). Everything is read as the signed-in learner, so RLS
 * applies: learners see published datasets, published challenges and hints, and only their
 * own attempts. Expected results and model solutions (exercise_solutions) are never read here.
 */

const toDataset = (d: { id: string; slug: string; version: number; name: string; description: string | null; asset_path: string; schema: unknown }): DatasetInfo => ({
  id: d.id,
  slug: d.slug,
  version: d.version,
  name: d.name,
  description: d.description,
  assetPath: d.asset_path,
  schema: (d.schema && typeof d.schema === "object" && Array.isArray((d.schema as DatasetSchema).tables) ? d.schema : { tables: [] }) as DatasetSchema,
});
const DATASET_COLUMNS = "id, slug, version, name, description, asset_path, schema, sort_order";

/** Published datasets (latest version of each slug first). */
export const listDatasets = cache(async (): Promise<DatasetInfo[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("sql_datasets").select(DATASET_COLUMNS).eq("status", "published").order("sort_order").order("version", { ascending: false });
  if (error) throw new DataAccessError("the practice datasets", error);
  const seen = new Set<string>();
  return (data ?? []).filter((d) => (seen.has(d.slug) ? false : (seen.add(d.slug), true))).map(toDataset);
});

export async function getDatasetBySlug(slug: string): Promise<DatasetInfo | null> {
  return (await listDatasets()).find((d) => d.slug === slug) ?? null;
}

// ---------------------------------------------------------------------------------------
// Challenges
// ---------------------------------------------------------------------------------------
export type AttemptSummary = {
  id: string;
  attemptNumber: number;
  sql: string;
  status: "success" | "error" | "rejected";
  passed: boolean;
  feedbackCode: string;
  createdAt: string;
};

export type ChallengeSummary = {
  id: string;
  slug: string;
  title: string;
  category: string | null;
  level: DifficultyLevel | null;
  required: boolean;
  maxAttempts: number | null;
  sortOrder: number;
  attempts: number;
  passed: boolean;
};

type ExerciseRow = {
  id: string; slug: string | null; title: string; category: string | null; level: DifficultyLevel | null;
  required_for_completion: boolean; max_attempts: number | null; sort_order: number; lesson_id: string | null;
};

const EXERCISE_COLUMNS = "id, slug, title, category, level, required_for_completion, max_attempts, sort_order, lesson_id";

async function ownAttempts(userId: string, exerciseIds: string[]) {
  if (!exerciseIds.length) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("exercise_attempts")
    .select("id, exercise_id, attempt_number, submitted_sql, execution_status, passed, feedback_code, created_at")
    .eq("user_id", userId)
    .in("exercise_id", exerciseIds)
    .order("attempt_number", { ascending: false });
  if (error) throw new DataAccessError("your SQL attempts", error);
  return data ?? [];
}

/** Published SQL challenges of the given lessons, with the learner's own pass state. */
export const getChallengesForLessons = cache(async (userId: string, lessonIdsKey: string): Promise<Array<ChallengeSummary & { lessonId: string }>> => {
  const lessonIds = lessonIdsKey.split(",").filter(Boolean);
  if (!lessonIds.length) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("exercises")
    .select(EXERCISE_COLUMNS)
    .in("lesson_id", lessonIds)
    .eq("exercise_type", "sql")
    .eq("status", "published")
    .not("slug", "is", null)
    .order("sort_order");
  if (error) throw new DataAccessError("the SQL challenges", error);
  const rows = (data ?? []) as ExerciseRow[];
  const attempts = await ownAttempts(userId, rows.map((r) => r.id));
  return rows.map((r) => {
    const mine = attempts.filter((a) => a.exercise_id === r.id);
    return {
      id: r.id, slug: r.slug!, title: r.title, category: r.category, level: r.level, required: r.required_for_completion,
      maxAttempts: r.max_attempts, sortOrder: r.sort_order, lessonId: r.lesson_id!, attempts: mine.length, passed: mine.some((a) => a.passed),
    };
  });
});

export async function getLessonChallenges(userId: string, lessonId: string) {
  return getChallengesForLessons(userId, lessonId);
}

/** "2 of 3 required challenges completed" per lesson, for course navigation. */
export async function getChallengeLabels(userId: string, lessonIds: string[]): Promise<Record<string, string>> {
  const all = await getChallengesForLessons(userId, [...lessonIds].sort().join(","));
  const out: Record<string, string> = {};
  for (const id of lessonIds) {
    const mine = all.filter((c) => c.lessonId === id);
    const required = mine.filter((c) => c.required);
    if (!mine.length) continue;
    const base = required.length ? required : mine;
    out[id] = `${base.filter((c) => c.passed).length} of ${base.length} ${required.length ? "required " : ""}challenge${base.length === 1 ? "" : "s"} completed`;
  }
  return out;
}

export type ChallengeDetail = ChallengeSummary & {
  lessonId: string;
  instructions: unknown;
  starterSql: string;
  solutionReveal: "never" | "after_pass";
  dataset: DatasetInfo;
  hints: Array<{ id: string; text: string; revealed: boolean }>;
  history: AttemptSummary[];
  /** Previous / next challenge in the lesson (slugs), for navigation. */
  previousSlug: string | null;
  nextSlug: string | null;
};

/** One challenge of a lesson by slug, for the learner (null if missing or not visible). */
export async function getChallenge(userId: string, lessonId: string, slug: string): Promise<ChallengeDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("exercises")
    .select(`${EXERCISE_COLUMNS}, instructions, starter_code, dataset_id, solution_reveal`)
    .eq("lesson_id", lessonId)
    .eq("exercise_type", "sql")
    .eq("status", "published")
    .order("sort_order");
  if (error) throw new DataAccessError("the challenge", error);
  const list = (data ?? []).filter((r) => r.slug);
  const index = list.findIndex((r) => r.slug === slug);
  const row = list[index];
  if (!row || !row.dataset_id) return null;

  const [datasetRes, hintsRes, revealsRes, attempts] = await Promise.all([
    supabase.from("sql_datasets").select(DATASET_COLUMNS).eq("id", row.dataset_id).maybeSingle(),
    supabase.from("exercise_hints").select("id, hint_text, sort_order").eq("exercise_id", row.id).order("sort_order"),
    supabase.from("exercise_hint_reveals").select("hint_id").eq("user_id", userId),
    ownAttempts(userId, [row.id]),
  ]);
  if (datasetRes.error || hintsRes.error || revealsRes.error) throw new DataAccessError("the challenge");
  if (!datasetRes.data) return null;
  const revealed = new Set((revealsRes.data ?? []).map((r) => r.hint_id));
  return {
    id: row.id, slug: row.slug!, title: row.title, category: row.category, level: row.level, required: row.required_for_completion,
    maxAttempts: row.max_attempts, sortOrder: row.sort_order, lessonId,
    attempts: attempts.length, passed: attempts.some((a) => a.passed),
    instructions: row.instructions, starterSql: row.starter_code ?? "", solutionReveal: row.solution_reveal,
    dataset: toDataset(datasetRes.data),
    hints: (hintsRes.data ?? []).map((h) => ({ id: h.id, text: h.hint_text, revealed: revealed.has(h.id) })),
    history: attempts.map((a) => ({
      id: a.id, attemptNumber: a.attempt_number, sql: a.submitted_sql, status: a.execution_status, passed: a.passed, feedbackCode: a.feedback_code, createdAt: a.created_at,
    })),
    previousSlug: list[index - 1]?.slug ?? null,
    nextSlug: list[index + 1]?.slug ?? null,
  };
}

/** First passing attempt per challenge (recent activity). */
export const getChallengeActivity = cache(async (userId: string): Promise<Array<{ exerciseId: string; title: string; lessonId: string | null; passedAt: string }>> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("exercise_attempts")
    .select("exercise_id, created_at")
    .eq("user_id", userId)
    .eq("passed", true)
    .order("created_at")
    .limit(200);
  if (error) throw new DataAccessError("your SQL activity", error);
  const first = new Map<string, string>();
  for (const a of data ?? []) if (!first.has(a.exercise_id)) first.set(a.exercise_id, a.created_at);
  if (!first.size) return [];
  const { data: meta, error: metaError } = await supabase.from("exercises").select("id, title, lesson_id").in("id", [...first.keys()]);
  if (metaError) throw new DataAccessError("the SQL challenges", metaError);
  return (meta ?? []).map((m) => ({ exerciseId: m.id, title: m.title, lessonId: m.lesson_id, passedAt: first.get(m.id)! }));
});
