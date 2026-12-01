// Deploys the generated practical-project content to a hosted project through the API, signed
// in as an admin (RLS admin policies; never the service-role key):
//   1. uploads the dataset files to the private 'learning-resources' bucket,
//   2. upserts their lesson_resources rows (with real sizes),
//   3. sets each project's data dictionary,
//   4. upserts the admin-only reviewer guides.
// Run after the migration and supabase/seed_projects.sql have been applied.
//
//   npm run content:projects
//   ADMIN_EMAIL=… ADMIN_PASSWORD=… node --env-file=.env.local scripts/push-project-content.mjs
import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

const { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: key, ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env;
if (!url || !key || !email || !password) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, ADMIN_EMAIL and ADMIN_PASSWORD.");
  process.exit(1);
}
const content = JSON.parse(await readFile("supabase/dev/resources/projects/content.json", "utf8"));
const supabase = createClient(url, key, { auth: { persistSession: false } });
const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
if (signInError) throw new Error(`Sign-in failed: ${signInError.message}`);
const must = (r, what) => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
};

const lessons = must(await supabase.from("lessons").select("id, slug").in("slug", [...new Set(content.resources.map((r) => r.lesson))]), "lessons");
for (const r of content.resources) {
  const lesson = lessons.find((l) => l.slug === r.lesson);
  if (!lesson) throw new Error(`lesson ${r.lesson} not found (apply seed.sql first)`);
  must(await supabase.storage.from("learning-resources").upload(r.path, await readFile(r.local), { contentType: r.mime, upsert: true }), `upload ${r.path}`);
  const row = { lesson_id: lesson.id, title: r.title, description: r.description, resource_type: "file", resource_format: r.format, storage_path: r.path, mime_type: r.mime, file_size_bytes: r.size, sort_order: r.sort };
  const existing = must(await supabase.from("lesson_resources").select("id").eq("storage_path", r.path).maybeSingle(), "lookup resource");
  must(existing ? await supabase.from("lesson_resources").update(row).eq("id", existing.id) : await supabase.from("lesson_resources").insert(row), `resource ${r.path}`);
  console.log(`resource ${r.path} (${r.size} bytes)`);
}

const projects = must(await supabase.from("projects").select("id, slug").in("slug", Object.keys(content.dictionaries)), "projects");
for (const p of projects) {
  must(await supabase.from("projects").update({ data_dictionary: content.dictionaries[p.slug] }).eq("id", p.id), `dictionary ${p.slug}`);
  must(await supabase.from("project_review_guides").upsert({ project_id: p.id, notes: content.guides[p.slug] }), `guide ${p.slug}`);
  console.log(`project ${p.slug}: data dictionary (${content.dictionaries[p.slug].length} columns) and reviewer guide`);
}
if (projects.length !== Object.keys(content.dictionaries).length) throw new Error("some projects are missing (apply seed_projects.sql first)");
await supabase.auth.signOut();
console.log("done");
