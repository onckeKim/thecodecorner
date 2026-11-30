// Deploys the generated SQL training content (supabase/sql-content.json, built by
// `npm run content:sql`) to a Supabase project through the normal API, signed in as an
// administrator. RLS allows only admins to write these tables; the service-role key is not
// used. Publishing runs the database's validation (exercise_problems) for every challenge.
//
//   ADMIN_EMAIL=… ADMIN_PASSWORD=… node --env-file=.env.local scripts/push-sql-content.mjs
//
// If SQL_GRADER_SECRET is set, it is also stored in the database (admin-only, write-only),
// so the app server and the database share it without it being pasted anywhere.
import { readFile } from "node:fs/promises";

import { createClient } from "@supabase/supabase-js";

const { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: key, ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env;
if (!url || !key || !email || !password) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, ADMIN_EMAIL and ADMIN_PASSWORD.");
  process.exit(1);
}
const content = JSON.parse(await readFile(new URL("../supabase/sql-content.json", import.meta.url), "utf8"));
const db = createClient(url, key, { auth: { persistSession: false } });
const { error: signInError } = await db.auth.signInWithPassword({ email, password });
if (signInError) throw new Error(`Sign-in failed: ${signInError.message}`);
const must = (r, what) => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
};

// Set/rotate the grading secret from this machine's environment (never printed).
if (process.env.SQL_GRADER_SECRET) {
  must(await db.rpc("set_sql_grader_secret", { p_value: process.env.SQL_GRADER_SECRET }), "grading secret");
  console.log("grading secret set from SQL_GRADER_SECRET");
}

const datasetIds = new Map();
for (const d of content.datasets) {
  const row = must(await db.from("sql_datasets").upsert({ ...d, status: "published" }, { onConflict: "slug,version" }).select("id").single(), `dataset ${d.slug}`);
  datasetIds.set(`${d.slug}@${d.version}`, row.id);
  console.log(`dataset ${d.slug} v${d.version}`);
}

const lessons = new Map(must(await db.from("lessons").select("id, slug"), "lessons").map((l) => [l.slug, l.id]));
for (const c of content.challenges) {
  const lessonId = lessons.get(c.lesson);
  if (!lessonId) throw new Error(`lesson ${c.lesson} not found (apply seed.sql first)`);
  const existing = must(await db.from("exercises").select("id, status").eq("lesson_id", lessonId).eq("slug", c.slug).maybeSingle(), `challenge ${c.slug}`);
  const fields = {
    lesson_id: lessonId, slug: c.slug, title: c.title, exercise_type: "sql", instructions: c.instructions, starter_code: c.starter_code,
    dataset_id: datasetIds.get(`${c.dataset.slug}@${c.dataset.version}`), category: c.category, level: c.level,
    required_for_completion: c.required_for_completion, max_attempts: c.max_attempts, solution_reveal: c.solution_reveal, sort_order: c.sort_order,
  };
  const exerciseId = existing
    ? (must(await db.from("exercises").update(fields).eq("id", existing.id).select("id").single(), `update ${c.slug}`), existing.id)
    : must(await db.from("exercises").insert({ ...fields, xp_reward: 0, status: "draft", created_by: null }).select("id").single(), `insert ${c.slug}`).id;
  must(await db.from("exercise_solutions").upsert({ exercise_id: exerciseId, ...c.key }, { onConflict: "exercise_id" }), `key ${c.slug}`);
  must(await db.from("exercise_hints").delete().eq("exercise_id", exerciseId), `hints ${c.slug}`);
  must(await db.from("exercise_hints").insert(c.hints.map((h, i) => ({ exercise_id: exerciseId, hint_text: h, sort_order: i + 1 }))), `hints ${c.slug}`);
  if (existing?.status !== "published") must(await db.from("exercises").update({ status: "published" }).eq("id", exerciseId), `publish ${c.slug}`);
  console.log(`challenge ${c.lesson} › ${c.slug}`);
}
await db.auth.signOut();
console.log(`Pushed ${content.datasets.length} datasets and ${content.challenges.length} challenges.`);
