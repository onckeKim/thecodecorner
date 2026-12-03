// Backs up the private Storage buckets (learning resources and project submissions) to a local
// folder, with a manifest of every file's size and SHA-256 so a restore can be verified.
//
// Database backups (Supabase daily backups / PITR, or pg_dump) do NOT contain Storage file
// contents, so this is the second half of a complete backup. It signs in as an administrator
// (no service-role key): admins can read both buckets through the normal storage policies.
//
//   BACKUP_ADMIN_EMAIL=… BACKUP_ADMIN_PASSWORD=… node --env-file=.env.local scripts/backup-storage.mjs ./backups
//
// The output contains learner submissions (personal data): keep it encrypted, access-controlled
// and inside the retention period agreed for project files. Never commit it.
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { createClient } from "@supabase/supabase-js";

const BUCKETS = ["learning-resources", "project-submissions"];
const out = join(process.argv[2] ?? "./backups", `storage-${new Date().toISOString().replace(/[:.]/g, "-")}`);
const { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: key, BACKUP_ADMIN_EMAIL: email, BACKUP_ADMIN_PASSWORD: password } = process.env;
if (!url || !key || !email || !password) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, BACKUP_ADMIN_EMAIL and BACKUP_ADMIN_PASSWORD.");
  process.exit(2);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });
const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
if (signInError) {
  console.error(`Sign-in failed: ${signInError.message}`);
  process.exit(1);
}

async function listAll(bucket, prefix = "") {
  const files = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error) throw new Error(`${bucket}/${prefix}: ${error.message}`);
    for (const item of data ?? []) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null) files.push(...(await listAll(bucket, path))); // folder
      else files.push(path);
    }
    if (!data || data.length < 1000) return files;
  }
}

const manifest = { createdAt: new Date().toISOString(), source: url, buckets: {} };
let failures = 0;
for (const bucket of BUCKETS) {
  const paths = await listAll(bucket);
  manifest.buckets[bucket] = [];
  for (const path of paths) {
    const { data, error } = await supabase.storage.from(bucket).download(path);
    if (error || !data) {
      failures++;
      console.error(`Could not download ${bucket}/${path}: ${error?.message}`);
      continue;
    }
    const bytes = Buffer.from(await data.arrayBuffer());
    const target = join(out, bucket, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
    manifest.buckets[bucket].push({ path, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
  }
  console.log(`${bucket}: ${manifest.buckets[bucket].length} of ${paths.length} files`);
}
await mkdir(out, { recursive: true });
await writeFile(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(`Backup written to ${out}${failures ? ` with ${failures} failures` : ""}`);
process.exit(failures ? 1 : 0);
