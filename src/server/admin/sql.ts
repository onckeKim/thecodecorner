import "server-only";

import { createClient } from "@/lib/supabase/server";
import { DataAccessError } from "@/server/curriculum/service";

import { DATASET_SQL } from "@/server/sql/datasets.generated";

/** Admin reads for SQL challenges and training datasets (protected solutions included). */
export async function listChallenges(filter: { status?: string }) {
  const supabase = await createClient();
  let q = supabase.from("exercises").select("id, slug, title, status, lesson_id, dataset_id, required_for_completion, category, updated_at").eq("exercise_type", "sql").order("lesson_id").order("sort_order");
  if (filter.status) q = q.eq("status", filter.status as "draft");
  const [ex, lessons, datasets, attempts] = await Promise.all([
    q, supabase.from("lessons").select("id, title"), supabase.from("sql_datasets").select("id, name, version"),
    supabase.from("exercise_attempts").select("exercise_id, passed"),
  ]);
  if (ex.error) throw new DataAccessError("SQL challenges", ex.error);
  const lt = new Map((lessons.data ?? []).map((l) => [l.id, l.title]));
  const dt = new Map((datasets.data ?? []).map((d) => [d.id, `${d.name} v${d.version}`]));
  return (ex.data ?? []).map((e) => ({
    ...e, lessonTitle: e.lesson_id ? lt.get(e.lesson_id) ?? "" : "—", datasetLabel: e.dataset_id ? dt.get(e.dataset_id) ?? "" : "—",
    attempts: (attempts.data ?? []).filter((a) => a.exercise_id === e.id).length,
    passes: (attempts.data ?? []).filter((a) => a.exercise_id === e.id && a.passed).length,
  }));
}

export async function getChallengeAdmin(id: string) {
  const supabase = await createClient();
  const { data: e, error } = await supabase.from("exercises")
    .select("id, slug, title, status, lesson_id, dataset_id, level, category, instructions, starter_code, required_for_completion, max_attempts, solution_reveal, exercise_type, updated_at")
    .eq("id", id).maybeSingle();
  if (error) throw new DataAccessError("the challenge", error);
  if (!e || e.exercise_type !== "sql") return null;
  const [sol, hints, attempts, problems] = await Promise.all([
    supabase.from("exercise_solutions").select("solution, expected_columns, expected_rows, dataset_checksum, order_matters, column_match, allow_extra_columns, numeric_tolerance, case_sensitive, ignore_duplicates, explanation, updated_at").eq("exercise_id", id).maybeSingle(),
    supabase.from("exercise_hints").select("id, hint_text, sort_order, updated_at").eq("exercise_id", id).order("sort_order"),
    supabase.from("exercise_attempts").select("id", { count: "exact", head: true }).eq("exercise_id", id),
    supabase.rpc("entity_publish_problems", { p_type: "exercise", p_id: id }),
  ]);
  return { challenge: e, solution: sol.data, hints: hints.data ?? [], attempts: attempts.count ?? 0, problems: (problems.data as string[] | null) ?? [] };
}

export async function listDatasetsAdmin() {
  const supabase = await createClient();
  const [ds, ex] = await Promise.all([
    supabase.from("sql_datasets").select("id, slug, version, name, description, dialect, source_type, asset_path, checksum, schema, status, updated_at").order("slug").order("version"),
    supabase.from("exercises").select("id, title, status, dataset_id"),
  ]);
  if (ds.error) throw new DataAccessError("datasets", ds.error);
  const { data: lessons } = await supabase.from("lessons").select("id, title, content");
  const { data: projects } = await supabase.from("projects").select("id, title, dataset_version, status").not("dataset_version", "is", null);
  return (ds.data ?? []).map((d) => {
    const used = (ex.data ?? []).filter((e) => e.dataset_id === d.id);
    const practice = (lessons ?? []).filter((l) => Array.isArray(l.content) && (l.content as { type?: string; dataset?: string }[]).some((b) => b?.type === "sql_practice" && b.dataset === d.slug));
    const bundled = DATASET_SQL[`${d.slug}@${d.version}`];
    return {
      ...d,
      challenges: used,
      practiceLessons: practice.map((l) => ({ id: l.id, title: l.title })),
      projects: projects ?? [],
      bundled: !!bundled,
      bundledMatches: !!bundled && bundled.checksum === d.checksum,
    };
  });
}
