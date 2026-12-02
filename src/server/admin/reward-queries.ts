import "server-only";

import { createClient } from "@/lib/supabase/server";

/** Options for scoping a count achievement to one project, course or path (by slug). */
export async function achievementScopes() {
  const supabase = await createClient();
  const [p, c, l] = await Promise.all([
    supabase.from("projects").select("slug, title").neq("status", "archived"),
    supabase.from("courses").select("slug, title").neq("status", "archived"),
    supabase.from("learning_paths").select("slug, title").neq("status", "archived"),
  ]);
  return [
    ...(p.data ?? []).map((x) => ({ value: `project:${x.slug}`, label: `Project: ${x.title}` })),
    ...(c.data ?? []).map((x) => ({ value: `course:${x.slug}`, label: `Course: ${x.title}` })),
    ...(l.data ?? []).map((x) => ({ value: `path:${x.slug}`, label: `Path: ${x.title}` })),
  ];
}
