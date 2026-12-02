import "server-only";

import { createClient } from "@/lib/supabase/server";
import { DataAccessError } from "@/server/curriculum/service";

/**
 * Curriculum reads for the admin CMS. Admins read drafts and archived items through RLS
 * ("published … or admin"); callers are inside the admin-only route group.
 */
const fail = (what: string) => (e: unknown): never => {
  throw new DataAccessError(what, e);
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rows = <T,>(r: { data: T | null; error: any }, what: string): T => (r.error ? fail(what)(r.error) : (r.data as T));

export type PathRow = { id: string; slug: string; title: string; summary: string | null; description: string | null; level: string | null; estimated_hours: number | null;
  certificate_code: string | null; status: string; sort_order: number; updated_at: string };
export type CourseRow = { id: string; path_id: string; slug: string; title: string; summary: string | null; description: string | null; level: string | null;
  estimated_hours: number | null; theme: string | null; status: string; sort_order: number; updated_at: string };
export type ModuleRow = { id: string; course_id: string; slug: string; title: string; summary: string | null; estimated_minutes: number | null; status: string; sort_order: number; updated_at: string };
export type LessonRow = { id: string; module_id: string; slug: string; title: string; summary: string | null; lesson_type: string; completion_type: string; is_required: boolean;
  estimated_minutes: number | null; video_url: string | null; content: unknown; status: string; sort_order: number; updated_at: string };

export async function listPaths() {
  const supabase = await createClient();
  const [paths, courses] = await Promise.all([
    supabase.from("learning_paths").select("id, slug, title, status, sort_order, updated_at").order("sort_order"),
    supabase.from("courses").select("id, path_id, status"),
  ]);
  return rows(paths, "learning paths").map((p) => ({ ...p, courses: (courses.data ?? []).filter((c) => c.path_id === p.id).length }));
}

export async function getPath(id: string) {
  const supabase = await createClient();
  const [path, courses, enrolments, certs] = await Promise.all([
    supabase.from("learning_paths").select("id, slug, title, summary, description, level, estimated_hours, certificate_code, status, sort_order, updated_at").eq("id", id).maybeSingle(),
    supabase.from("courses").select("id, title, slug, status, sort_order").eq("path_id", id).order("sort_order"),
    supabase.from("enrolments").select("id", { count: "exact", head: true }).eq("path_id", id),
    supabase.from("certificates").select("id", { count: "exact", head: true }).eq("path_id", id),
  ]);
  const p = rows(path, "the learning path") as PathRow | null;
  if (!p) return null;
  return { path: p, courses: rows(courses, "courses"), enrolments: enrolments.count ?? 0, certificates: certs.count ?? 0 };
}

export async function listCourses(filter: { status?: string; path?: string }) {
  const supabase = await createClient();
  let q = supabase.from("courses").select("id, path_id, title, slug, status, sort_order, updated_at").order("sort_order");
  if (filter.status) q = q.eq("status", filter.status as "draft");
  if (filter.path) q = q.eq("path_id", filter.path);
  const [courses, paths, modules, prereqs] = await Promise.all([
    q,
    supabase.from("learning_paths").select("id, title, sort_order").order("sort_order"),
    supabase.from("modules").select("id, course_id"),
    supabase.from("course_prerequisites").select("course_id, required_course_id"),
  ]);
  const pathTitle = new Map((paths.data ?? []).map((p) => [p.id, p.title]));
  const titles = new Map((courses.data ?? []).map((c) => [c.id, c.title]));
  return {
    paths: paths.data ?? [],
    courses: rows(courses, "courses").map((c) => ({
      ...c,
      pathTitle: pathTitle.get(c.path_id) ?? "",
      modules: (modules.data ?? []).filter((m) => m.course_id === c.id).length,
      requires: (prereqs.data ?? []).filter((p) => p.course_id === c.id).map((p) => titles.get(p.required_course_id) ?? "another course"),
    })),
  };
}

export async function getCourse(id: string) {
  const supabase = await createClient();
  const course = rows(await supabase.from("courses").select("id, path_id, slug, title, summary, description, level, estimated_hours, theme, status, sort_order, updated_at").eq("id", id).maybeSingle(), "the course") as CourseRow | null;
  if (!course) return null;
  const [modules, siblings, prereqs, progress, paths] = await Promise.all([
    supabase.from("modules").select("id, title, slug, status, sort_order").eq("course_id", id).order("sort_order"),
    supabase.from("courses").select("id, title, status, sort_order").eq("path_id", course.path_id).neq("id", id).order("sort_order"),
    supabase.from("course_prerequisites").select("required_course_id").eq("course_id", id),
    supabase.from("course_progress").select("user_id", { count: "exact", head: true }).eq("course_id", id),
    supabase.from("learning_paths").select("id, title").order("sort_order"),
  ]);
  return {
    course,
    modules: rows(modules, "modules"),
    siblings: rows(siblings, "courses"),
    requires: (prereqs.data ?? []).map((p) => p.required_course_id),
    learners: progress.count ?? 0,
    paths: paths.data ?? [],
  };
}

export async function listModules(filter: { status?: string; course?: string }) {
  const supabase = await createClient();
  let q = supabase.from("modules").select("id, course_id, title, slug, status, sort_order, updated_at");
  if (filter.status) q = q.eq("status", filter.status as "draft");
  if (filter.course) q = q.eq("course_id", filter.course);
  const [mods, courses, lessons] = await Promise.all([q, supabase.from("courses").select("id, title, sort_order").order("sort_order"), supabase.from("lessons").select("id, module_id")]);
  const order = new Map((courses.data ?? []).map((c) => [c.id, c]));
  return {
    courses: courses.data ?? [],
    modules: rows(mods, "modules")
      .sort((a, b) => (order.get(a.course_id)?.sort_order ?? 0) - (order.get(b.course_id)?.sort_order ?? 0) || a.sort_order - b.sort_order)
      .map((m) => ({ ...m, courseTitle: order.get(m.course_id)?.title ?? "", lessons: (lessons.data ?? []).filter((l) => l.module_id === m.id).length })),
  };
}

export async function getModule(id: string) {
  const supabase = await createClient();
  const mod = rows(await supabase.from("modules").select("id, course_id, slug, title, summary, estimated_minutes, status, sort_order, updated_at").eq("id", id).maybeSingle(), "the module") as ModuleRow | null;
  if (!mod) return null;
  const [lessons, courses] = await Promise.all([
    supabase.from("lessons").select("id, title, slug, status, sort_order, completion_type, is_required").eq("module_id", id).order("sort_order"),
    supabase.from("courses").select("id, title, path_id, sort_order").order("sort_order"),
  ]);
  return { module: mod, lessons: rows(lessons, "lessons"), courses: courses.data ?? [] };
}

/** Module options labelled "Course › Module", in curriculum order. */
export async function moduleOptions() {
  const supabase = await createClient();
  const [mods, courses] = await Promise.all([supabase.from("modules").select("id, title, course_id, sort_order, status"), supabase.from("courses").select("id, title, sort_order")]);
  const c = new Map((courses.data ?? []).map((x) => [x.id, x]));
  return (mods.data ?? [])
    .filter((m) => m.status !== "archived")
    .sort((a, b) => (c.get(a.course_id)?.sort_order ?? 0) - (c.get(b.course_id)?.sort_order ?? 0) || a.sort_order - b.sort_order)
    .map((m) => ({ value: m.id, label: `${c.get(m.course_id)?.title ?? "?"} › ${m.title}` }));
}

/** Lesson options labelled "Course › Module › Lesson". */
export async function lessonOptions(filter?: { completionType?: string }) {
  const supabase = await createClient();
  let q = supabase.from("lessons").select("id, title, module_id, sort_order, status, completion_type");
  if (filter?.completionType) q = q.eq("completion_type", filter.completionType as "manual");
  const [lessons, mods, courses] = await Promise.all([q, supabase.from("modules").select("id, title, course_id, sort_order"), supabase.from("courses").select("id, title, sort_order")]);
  const m = new Map((mods.data ?? []).map((x) => [x.id, x]));
  const c = new Map((courses.data ?? []).map((x) => [x.id, x]));
  const key = (l: { module_id: string; sort_order: number }) => {
    const mm = m.get(l.module_id);
    return (c.get(mm?.course_id ?? "")?.sort_order ?? 0) * 1e6 + (mm?.sort_order ?? 0) * 1e3 + l.sort_order;
  };
  return (lessons.data ?? [])
    .filter((l) => l.status !== "archived")
    .sort((a, b) => key(a) - key(b))
    .map((l) => {
      const mm = m.get(l.module_id);
      return { value: l.id, label: `${c.get(mm?.course_id ?? "")?.title ?? "?"} › ${mm?.title ?? "?"} › ${l.title}` };
    });
}

export async function listLessons(filter: { status?: string; module?: string; q?: string; page: number; pageSize: number }) {
  const supabase = await createClient();
  let q = supabase.from("lessons").select("id, module_id, title, slug, status, sort_order, completion_type, lesson_type, updated_at", { count: "exact" });
  if (filter.status) q = q.eq("status", filter.status as "draft");
  if (filter.module) q = q.eq("module_id", filter.module);
  if (filter.q) q = q.or(`title.ilike.%${filter.q.replace(/[%_,()]/g, " ")}%,slug.ilike.%${filter.q.replace(/[%_,()]/g, " ")}%`);
  const from = (filter.page - 1) * filter.pageSize;
  const [lessons, mods, courses] = await Promise.all([
    q.order("module_id").order("sort_order").range(from, from + filter.pageSize - 1),
    supabase.from("modules").select("id, title, course_id"),
    supabase.from("courses").select("id, title"),
  ]);
  const m = new Map((mods.data ?? []).map((x) => [x.id, x]));
  const c = new Map((courses.data ?? []).map((x) => [x.id, x.title]));
  return {
    total: lessons.count ?? 0,
    lessons: rows(lessons, "lessons").map((l) => ({ ...l, context: `${c.get(m.get(l.module_id)?.course_id ?? "") ?? ""} › ${m.get(l.module_id)?.title ?? ""}` })),
  };
}

export async function getLesson(id: string) {
  const supabase = await createClient();
  const lesson = rows(await supabase.from("lessons").select("id, module_id, slug, title, summary, lesson_type, completion_type, is_required, estimated_minutes, video_url, content, status, sort_order, updated_at").eq("id", id).maybeSingle(), "the lesson") as LessonRow | null;
  if (!lesson) return null;
  const [resources, assessments, challenges, projects, progress, problems, datasets] = await Promise.all([
    supabase.from("lesson_resources").select("id, title, resource_type, resource_format, storage_path, external_url, file_size_bytes, sort_order").eq("lesson_id", id).order("sort_order"),
    supabase.from("assessments").select("id, title, status").eq("lesson_id", id),
    supabase.from("exercises").select("id, title, status, slug").eq("lesson_id", id).order("sort_order"),
    supabase.from("projects").select("id, title, status").eq("lesson_id", id),
    supabase.from("lesson_progress").select("user_id", { count: "exact", head: true }).eq("lesson_id", id),
    supabase.rpc("entity_publish_problems", { p_type: "lesson", p_id: id }),
    supabase.from("sql_datasets").select("slug, name, version, status").order("sort_order"),
  ]);
  return {
    lesson,
    resources: rows(resources, "resources"),
    assessments: assessments.data ?? [],
    challenges: challenges.data ?? [],
    projects: projects.data ?? [],
    learners: progress.count ?? 0,
    problems: (problems.data as string[] | null) ?? [],
    datasets: (datasets.data ?? []).filter((d) => d.status === "published"),
  };
}

/** Breadcrumb context for a module id: course + path. */
export async function moduleContext(moduleId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("modules").select("id, title, course_id, courses(id, title, path_id, learning_paths(id, slug, title))").eq("id", moduleId).maybeSingle();
  return data;
}
