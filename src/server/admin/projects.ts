import "server-only";

import { createClient } from "@/lib/supabase/server";
import { DataAccessError } from "@/server/curriculum/service";

/** Admin reads of projects (incl. the capstone) with their configuration. */
export async function listProjectsAdmin() {
  const supabase = await createClient();
  const [p, subs, lessons] = await Promise.all([
    supabase.from("projects").select("id, slug, title, kind, project_type, status, lesson_id, pass_mark_percent, updated_at").order("sort_order"),
    supabase.from("project_submissions").select("project_id, status"),
    supabase.from("lessons").select("id, title"),
  ]);
  if (p.error) throw new DataAccessError("projects", p.error);
  const lt = new Map((lessons.data ?? []).map((l) => [l.id, l.title]));
  return (p.data ?? []).map((x) => {
    const s = (subs.data ?? []).filter((y) => y.project_id === x.id && y.status !== "draft");
    return { ...x, lessonTitle: x.lesson_id ? lt.get(x.lesson_id) ?? "" : "—", submissions: s.length, awaiting: s.filter((y) => y.status === "submitted" || y.status === "under_review").length };
  });
}

export async function getProjectAdmin(id: string) {
  const supabase = await createClient();
  const { data: p, error } = await supabase.from("projects").select("*").eq("id", id).maybeSingle();
  if (error) throw new DataAccessError("the project", error);
  if (!p) return null;
  const [reqs, dels, crit, critical, guide, subs, problems] = await Promise.all([
    supabase.from("project_requirements").select("id, section, title, description, is_required, criterion_id, sort_order").eq("project_id", id).order("sort_order"),
    supabase.from("project_deliverables").select("id, key, title, description, is_required, allowed_extensions, max_size_bytes, max_files, sort_order").eq("project_id", id).order("sort_order"),
    supabase.from("project_rubric_criteria").select("id, title, description, max_points, min_points, sort_order").eq("project_id", id).order("sort_order"),
    supabase.from("project_critical_requirements").select("id, title, description, sort_order").eq("project_id", id).order("sort_order"),
    supabase.from("project_review_guides").select("notes, updated_at").eq("project_id", id).maybeSingle(),
    supabase.from("project_submissions").select("id", { count: "exact", head: true }).eq("project_id", id).neq("status", "draft"),
    supabase.rpc("entity_publish_problems", { p_type: "project", p_id: id }),
  ]);
  return {
    project: p,
    requirements: reqs.data ?? [],
    deliverables: dels.data ?? [],
    criteria: crit.data ?? [],
    critical: critical.data ?? [],
    guide: guide.data,
    submissions: subs.count ?? 0,
    problems: (problems.data as string[] | null) ?? [],
  };
}
