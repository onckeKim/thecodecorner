// DEVELOPMENT ONLY: uploads supabase/dev/resources/* to the private 'learning-resources'
// bucket and prints each file's size. Uploading requires an admin account (storage policy).
//
//   ADMIN_EMAIL=… ADMIN_PASSWORD=… node --env-file=.env.local scripts/upload-dev-resources.mjs
//
// Then record sizes with the SQL it prints. Never uses the service-role key.
import { readFile, stat } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

const FILES = [
  { local: "supabase/dev/resources/sample-orders.csv", path: "data-analyst/data-fundamentals/sample-orders.csv", type: "text/csv" },
  { local: "supabase/dev/resources/kpi-cheat-sheet.pdf", path: "data-analyst/data-fundamentals/kpi-cheat-sheet.pdf", type: "application/pdf" },
];

const { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: key, ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env;
if (!url || !key || !email || !password) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, ADMIN_EMAIL and ADMIN_PASSWORD.");
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });
const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
if (signInError) throw new Error(`Sign-in failed: ${signInError.message}`);

const updates = [];
for (const f of FILES) {
  const body = await readFile(f.local);
  const { error } = await supabase.storage.from("learning-resources").upload(f.path, body, { contentType: f.type, upsert: true });
  if (error) throw new Error(`Upload of ${f.path} failed: ${error.message}`);
  const size = (await stat(f.local)).size;
  console.log(`uploaded ${f.path} (${size} bytes)`);
  updates.push(`update public.lesson_resources set file_size_bytes = ${size}, mime_type = '${f.type}' where storage_path = '${f.path}';`);
}
await supabase.auth.signOut();
console.log("\n-- Record file sizes:\n" + updates.join("\n"));
