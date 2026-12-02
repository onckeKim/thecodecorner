"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { compareResults, type Cell } from "@/lib/sql/compare";
import { checkSqlPolicy } from "@/lib/sql/policy";
import { createClient } from "@/lib/supabase/server";
import { DATASET_SQL } from "@/server/sql/datasets.generated";
import { executeSandboxed } from "@/server/sql/executor";

import { adminAction, AdminInputError, fail, must, ok, one, type ActionResult } from "./guard";
import { checkbox, guardPublishedSlug, optNumber, optText, parseForm, reqText, resolveSlug, updateIfUnchanged, uuidOrNull } from "./forms";

const CATEGORIES = ["select_columns", "filter_rows", "sort_results", "remove_duplicates", "aggregate", "group_results", "filter_groups", "classify_rows", "join_tables", "null_handling", "subqueries"] as const;
const done = (message: string, redirectTo?: string) => {
  revalidatePath("/", "layout");
  return ok(message, redirectTo ? { redirectTo } : {});
};

const challengeSchema = z.object({
  id: uuidOrNull.optional(),
  _updated_at: z.string().optional(),
  confirm_slug: checkbox.optional(),
  lesson_id: z.uuid("Choose the lesson"),
  title: reqText(160, "A title"),
  slug: optText(80),
  dataset_id: z.uuid("Choose a training dataset"),
  level: z.preprocess((v) => (v === "" ? null : v), z.enum(["beginner", "intermediate", "advanced"]).nullable()),
  category: z.preprocess((v) => (v === "" ? null : v), z.enum(CATEGORIES).nullable()),
  starter_code: optText(5000),
  required_for_completion: checkbox,
  max_attempts: optNumber(1, 1000, true),
  solution_reveal: z.enum(["never", "after_pass"]),
});

export async function saveChallengeAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parseForm(challengeSchema, formData);
    const slug = resolveSlug(f.slug, f.title);
    const supabase = await createClient();
    const payload = { lesson_id: f.lesson_id, title: f.title, slug, dataset_id: f.dataset_id, level: f.level, category: f.category, starter_code: f.starter_code,
      required_for_completion: f.required_for_completion, max_attempts: f.max_attempts, solution_reveal: f.solution_reveal };
    if (!f.id) {
      const last = must(await supabase.from("exercises").select("sort_order").eq("lesson_id", f.lesson_id).order("sort_order", { ascending: false }).limit(1));
      const row = one(await supabase.from("exercises").insert({ ...payload, exercise_type: "sql", instructions: [{ type: "paragraph", text: "Describe the task here." }], sort_order: (last?.[0]?.sort_order ?? 0) + 10 }).select("id").single());
      return done("Challenge created as a draft. Write the instructions and the protected model query next.", `/admin/sql-challenges/${row.id}`);
    }
    const cur = one(await supabase.from("exercises").select("slug, status, dataset_id").eq("id", f.id).single());
    guardPublishedSlug({ slug: cur.slug ?? "", status: cur.status }, slug, !!f.confirm_slug);
    if (cur.status === "published" && cur.dataset_id !== f.dataset_id) return fail("Unpublish the challenge before switching its dataset: its tested result belongs to the current dataset.");
    return (await updateIfUnchanged("exercises", f.id, f._updated_at, payload)) ?? done("Saved.");
  });
}

const validationSchema = z.object({
  exercise_id: z.uuid(),
  solution: reqText(5000, "The model query"),
  order_matters: checkbox,
  column_match: z.enum(["names", "position"]),
  allow_extra_columns: checkbox,
  case_sensitive: checkbox,
  ignore_duplicates: checkbox,
  numeric_tolerance: optNumber(0, 1),
  explanation: optText(2000),
  sample_answer: optText(5000),
  intent: z.enum(["test", "save"]),
});

type Expected = { columns: string[]; rows: Cell[][] };

/** Runs the model query against the challenge's bundled dataset version in the grading sandbox. */
async function runModel(datasetId: string, solution: string): Promise<{ expected: Expected; checksum: string; datasetLabel: string }> {
  const supabase = await createClient();
  const ds = one(await supabase.from("sql_datasets").select("slug, version, checksum, name, status").eq("id", datasetId).maybeSingle());
  const bundled = DATASET_SQL[`${ds.slug}@${ds.version}`];
  if (!bundled) throw new AdminInputError(`The dataset ${ds.name} v${ds.version} isn't bundled with this version of the app, so it can't be tested.`);
  if (bundled.checksum !== ds.checksum) throw new AdminInputError(`The bundled copy of ${ds.name} v${ds.version} doesn't match the registered version (checksum differs). Redeploy the app or register the dataset again.`);
  const policy = checkSqlPolicy(solution);
  if (!policy.ok) throw new AdminInputError("Check the highlighted fields.", { solution: policy.message });
  const r = await executeSandboxed(bundled.sql, policy.sql);
  if (!r.ok) {
    const why = r.kind === "timeout" ? "it took too long" : r.kind === "unavailable" ? "the SQL engine isn't available" : r.message;
    throw new AdminInputError("Check the highlighted fields.", { solution: `The model query failed on ${ds.name} v${ds.version}: ${why}` });
  }
  if (r.truncated) throw new AdminInputError("Check the highlighted fields.", { solution: "The result is too large to use as an expected result. Narrow the query." });
  if (!r.columns.length) throw new AdminInputError("Check the highlighted fields.", { solution: "The query returns no columns." });
  if (new Set(r.columns.map((c) => c.toLowerCase())).size !== r.columns.length) throw new AdminInputError("Check the highlighted fields.", { solution: "Two result columns have the same name. Give each column a distinct alias." });
  return { expected: { columns: r.columns, rows: r.rows }, checksum: ds.checksum, datasetLabel: `${ds.name} v${ds.version}` };
}

/**
 * Tests (and optionally saves) the protected validation: the model query must run on the
 * selected dataset version and produce a usable result; ordered results must be unambiguous.
 * The expected result is stored only in the admin-only exercise_solutions table.
 * An optional sample learner answer is graded against it exactly like the real grader does.
 */
export async function saveValidationAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parseForm(validationSchema, formData);
    const supabase = await createClient();
    const ex = one(await supabase.from("exercises").select("id, dataset_id, status").eq("id", f.exercise_id).maybeSingle());
    if (!ex.dataset_id) return fail("Choose a dataset for the challenge first.");
    const { expected, checksum, datasetLabel } = await runModel(ex.dataset_id, f.solution);
    const config = { orderMatters: f.order_matters, columnMatch: f.column_match, allowExtraColumns: f.allow_extra_columns, numericTolerance: f.numeric_tolerance ?? 0.005,
      caseSensitive: f.case_sensitive, ignoreDuplicates: f.ignore_duplicates };
    if (config.orderMatters) {
      const keys = expected.rows.map((r) => JSON.stringify(r));
      if (new Set(keys).size !== keys.length) throw new AdminInputError("Check the highlighted fields.", { order_matters: "With order checking on, the expected result has identical rows, so more than one order would be correct. Add a tie-breaker to ORDER BY." });
    }
    let sample: { passed: boolean; message: string } | null = null;
    if (f.sample_answer) {
      const bundled = DATASET_SQL[Object.keys(DATASET_SQL).find((k) => DATASET_SQL[k]!.checksum === checksum)!]!;
      const policy = checkSqlPolicy(f.sample_answer);
      if (!policy.ok) sample = { passed: false, message: policy.message };
      else {
        const r = await executeSandboxed(bundled.sql, policy.sql);
        sample = r.ok ? compareResults({ columns: r.columns, rows: r.rows }, expected, config) : { passed: false, message: r.kind === "error" ? r.message : "The sample answer didn't run." };
      }
    }
    const preview = { columns: expected.columns, rows: expected.rows.slice(0, 10), total: expected.rows.length, datasetLabel, sample };
    if (f.intent === "test") return ok(`The model query ran on ${datasetLabel} and returned ${expected.rows.length} row${expected.rows.length === 1 ? "" : "s"}. Nothing was saved.`, { data: preview });
    must(await supabase.from("exercise_solutions").upsert({
      exercise_id: f.exercise_id, solution: f.solution, checker: {}, expected_columns: expected.columns, expected_rows: expected.rows, dataset_checksum: checksum,
      order_matters: config.orderMatters, column_match: config.columnMatch, allow_extra_columns: config.allowExtraColumns, numeric_tolerance: config.numericTolerance,
      case_sensitive: config.caseSensitive, ignore_duplicates: config.ignoreDuplicates, explanation: f.explanation,
    }).select("exercise_id"));
    revalidatePath("/", "layout");
    return ok(`Validation saved: tested on ${datasetLabel} (${expected.rows.length} expected row${expected.rows.length === 1 ? "" : "s"}).${ex.status === "published" ? " Learners are graded against the new result from now on." : ""}`, { data: preview });
  });
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").replace(/;\s*$/, "").trim();

/** Adds or edits a hint. Hints may not contain the protected model query. */
export async function saveHintAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parseForm(z.object({ exercise_id: z.uuid(), id: uuidOrNull.optional(), hint_text: reqText(1000, "The hint") }), formData);
    const supabase = await createClient();
    const sol = must(await supabase.from("exercise_solutions").select("solution").eq("exercise_id", f.exercise_id).maybeSingle());
    if (sol?.solution && norm(sol.solution).length > 12 && norm(f.hint_text).includes(norm(sol.solution))) {
      throw new AdminInputError("Check the highlighted fields.", { hint_text: "This hint contains the full model answer. Hints should guide, not give the solution away." });
    }
    if (f.id) must(await supabase.from("exercise_hints").update({ hint_text: f.hint_text }).eq("id", f.id).select("id"));
    else {
      const last = must(await supabase.from("exercise_hints").select("sort_order").eq("exercise_id", f.exercise_id).order("sort_order", { ascending: false }).limit(1));
      must(await supabase.from("exercise_hints").insert({ exercise_id: f.exercise_id, hint_text: f.hint_text, sort_order: (last?.[0]?.sort_order ?? 0) + 10 }).select("id"));
    }
    return done(f.id ? "Hint saved." : "Hint added.");
  });
}

export async function deleteHintAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const id = z.uuid().parse(formData.get("id"));
    const supabase = await createClient();
    const h = one(await supabase.from("exercise_hints").select("exercise_id").eq("id", id).maybeSingle());
    const ex = one(await supabase.from("exercises").select("status").eq("id", h.exercise_id).single());
    if (ex.status === "published") return fail("Hints of a published challenge can be edited but not deleted (learners may have revealed them). Unpublish the challenge first.");
    must(await supabase.from("exercise_hints").delete().eq("id", id).select("id"));
    return done("Hint deleted.");
  });
}
