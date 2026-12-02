"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { parseContent } from "@/lib/content/blocks";
import { createClient } from "@/lib/supabase/server";

import { COMPLETION_TYPES, LESSON_TYPES } from "./common";
import { AdminInputError, adminAction, fail, must, ok, one, type ActionResult } from "./guard";
import { checkbox, guardPublishedSlug, httpsUrl, optNumber, optText, parseForm, reqText, resolveSlug, updateIfUnchanged, uuidOrNull } from "./forms";

const LEVELS = ["beginner", "intermediate", "advanced"] as const;
const level = z.preprocess((v) => (v === "" ? null : v), z.enum(LEVELS).nullable());
const meta = { id: uuidOrNull.optional(), _updated_at: z.string().optional(), confirm_slug: checkbox.optional() };

async function current(table: "learning_paths" | "courses" | "modules" | "lessons", id: string) {
  const supabase = await createClient();
  return must(await supabase.from(table).select("slug, status").eq("id", id).maybeSingle()) as { slug: string; status: string } | null;
}

function done(message: string, redirectTo?: string): ActionResult {
  revalidatePath("/", "layout");
  return ok(message, redirectTo ? { redirectTo } : {});
}

// Learning paths ---------------------------------------------------------------------------------
const pathSchema = z.object({
  ...meta,
  title: reqText(160, "A title"),
  slug: optText(80),
  summary: optText(400),
  description: optText(4000),
  level,
  estimated_hours: optNumber(0, 2000),
  certificate_code: z.preprocess((v) => (typeof v === "string" ? v.trim().toUpperCase() : v), z.string().regex(/^([A-Z]{2,6})?$/, "2–6 capital letters, e.g. DA").transform((v) => v || null)),
});

export async function savePathAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parseForm(pathSchema, formData);
    const slug = resolveSlug(f.slug, f.title);
    const payload = { title: f.title, slug, summary: f.summary, description: f.description, level: f.level, estimated_hours: f.estimated_hours, certificate_code: f.certificate_code };
    const supabase = await createClient();
    if (!f.id) {
      const row = one(await supabase.from("learning_paths").insert(payload).select("id").single());
      return done("Learning path created as a draft.", `/admin/paths/${row.id}`);
    }
    guardPublishedSlug(await current("learning_paths", f.id), slug, !!f.confirm_slug);
    return (await updateIfUnchanged("learning_paths", f.id, f._updated_at, payload)) ?? done("Saved.");
  });
}

// Courses ------------------------------------------------------------------------------------------------
const THEMES = ["sql", "powerbi", "excel", "dax", "model"] as const;
const courseSchema = z.object({
  ...meta,
  path_id: z.uuid("Choose a learning path"),
  title: reqText(160, "A title"),
  slug: optText(80),
  summary: optText(400),
  description: optText(4000),
  level,
  estimated_hours: optNumber(0, 1000),
  theme: z.preprocess((v) => (v === "" ? null : v), z.enum(THEMES).nullable()),
});

export async function saveCourseAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parseForm(courseSchema, formData);
    const slug = resolveSlug(f.slug, f.title);
    const payload = { path_id: f.path_id, title: f.title, slug, summary: f.summary, description: f.description, level: f.level, estimated_hours: f.estimated_hours, theme: f.theme };
    const supabase = await createClient();
    if (!f.id) {
      const last = must(await supabase.from("courses").select("sort_order").eq("path_id", f.path_id).order("sort_order", { ascending: false }).limit(1));
      const row = one(await supabase.from("courses").insert({ ...payload, sort_order: (last?.[0]?.sort_order ?? 0) + 10 }).select("id").single());
      return done("Course created as a draft.", `/admin/courses/${row.id}`);
    }
    guardPublishedSlug(await current("courses", f.id), slug, !!f.confirm_slug);
    return (await updateIfUnchanged("courses", f.id, f._updated_at, payload)) ?? done("Saved.");
  });
}

/**
 * Replaces a course's prerequisites. The database rejects cycles, self-references and courses
 * from other paths; archived courses can't be required (they could never be completed).
 */
export async function saveCoursePrerequisitesAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const courseId = z.uuid().parse(formData.get("course_id"));
    const wanted = z.array(z.uuid()).max(50).parse(formData.getAll("requires"));
    const supabase = await createClient();
    const archived = must(await supabase.from("courses").select("title").in("id", wanted.length ? wanted : ["00000000-0000-0000-0000-000000000000"]).eq("status", "archived"));
    if (archived?.length) return fail(`Archived courses can't be prerequisites (${archived.map((a) => a.title).join(", ")}): learners could never complete them.`);
    const existing = (must(await supabase.from("course_prerequisites").select("required_course_id").eq("course_id", courseId)) ?? []).map((r) => r.required_course_id);
    const remove = existing.filter((x) => !wanted.includes(x));
    const add = wanted.filter((x) => !existing.includes(x));
    if (remove.length) must(await supabase.from("course_prerequisites").delete().eq("course_id", courseId).in("required_course_id", remove).select("course_id"));
    if (add.length) must(await supabase.from("course_prerequisites").insert(add.map((r) => ({ course_id: courseId, required_course_id: r }))).select("course_id"));
    return done(add.length || remove.length ? "Prerequisites saved." : "No changes.");
  });
}

// Modules --------------------------------------------------------------------------------------------------
const moduleSchema = z.object({
  ...meta,
  course_id: z.uuid("Choose a course"),
  title: reqText(160, "A title"),
  slug: optText(80),
  summary: optText(600),
  estimated_minutes: optNumber(0, 10000, true),
});

export async function saveModuleAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parseForm(moduleSchema, formData);
    const slug = resolveSlug(f.slug, f.title);
    const payload = { course_id: f.course_id, title: f.title, slug, summary: f.summary, estimated_minutes: f.estimated_minutes };
    const supabase = await createClient();
    if (!f.id) {
      const last = must(await supabase.from("modules").select("sort_order").eq("course_id", f.course_id).order("sort_order", { ascending: false }).limit(1));
      const row = one(await supabase.from("modules").insert({ ...payload, sort_order: (last?.[0]?.sort_order ?? 0) + 10 }).select("id").single());
      return done("Module created as a draft.", `/admin/modules/${row.id}`);
    }
    guardPublishedSlug(await current("modules", f.id), slug, !!f.confirm_slug);
    return (await updateIfUnchanged("modules", f.id, f._updated_at, payload)) ?? done("Saved.");
  });
}

// Lessons -------------------------------------------------------------------------------------------------------
const lessonSchema = z.object({
  ...meta,
  module_id: z.uuid("Choose a module"),
  title: reqText(160, "A title"),
  slug: optText(80),
  summary: optText(600),
  lesson_type: z.enum(LESSON_TYPES, "Choose a lesson type"),
  completion_type: z.enum(COMPLETION_TYPES, "Choose how the lesson is completed"),
  is_required: checkbox,
  estimated_minutes: optNumber(0, 1000, true),
  video_url: httpsUrl,
});

export async function saveLessonAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parseForm(lessonSchema, formData);
    const slug = resolveSlug(f.slug, f.title);
    if (f.lesson_type === "video" && !f.video_url) throw new AdminInputError("Check the highlighted fields.", { video_url: "A video lesson needs a video address." });
    const payload = { module_id: f.module_id, title: f.title, slug, summary: f.summary, lesson_type: f.lesson_type, completion_type: f.completion_type, is_required: f.is_required, estimated_minutes: f.estimated_minutes, video_url: f.video_url };
    const supabase = await createClient();
    if (!f.id) {
      const last = must(await supabase.from("lessons").select("sort_order").eq("module_id", f.module_id).order("sort_order", { ascending: false }).limit(1));
      const row = one(await supabase.from("lessons").insert({ ...payload, sort_order: (last?.[0]?.sort_order ?? 0) + 10 }).select("id").single());
      return done("Lesson created as a draft. Add its content below.", `/admin/lessons/${row.id}`);
    }
    const cur = await current("lessons", f.id);
    guardPublishedSlug(cur, slug, !!f.confirm_slug);
    if (cur?.status === "published") {
      // Changing how a published lesson is completed must still leave it valid.
      const before = one(await supabase.from("lessons").select("completion_type").eq("id", f.id).single());
      if (before.completion_type !== f.completion_type) {
        const err = await updateIfUnchanged("lessons", f.id, f._updated_at, payload);
        if (err) return err;
        const problems = must(await supabase.rpc("entity_publish_problems", { p_type: "lesson", p_id: f.id })) ?? [];
        if (problems.length) {
          must(await supabase.from("lessons").update({ completion_type: before.completion_type }).eq("id", f.id).select("id"));
          return fail(`That completion type would make this published lesson invalid: ${problems.join("; ")}. Unpublish it first, or attach the activity.`);
        }
        return done("Saved.");
      }
    }
    return (await updateIfUnchanged("lessons", f.id, f._updated_at, payload)) ?? done("Saved.");
  });
}

// Content blocks (lessons, SQL challenge instructions, project briefs) -------------------------------------------------
const BLOCK_TARGETS = {
  lesson: { table: "lessons", column: "content" },
  exercise: { table: "exercises", column: "instructions" },
  project: { table: "projects", column: "brief" },
} as const;

/** Validates every block with the learner renderer's own schema before saving. */
export async function saveBlocksAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const target = z.enum(["lesson", "exercise", "project"]).parse(formData.get("target"));
    const id = z.uuid().parse(formData.get("id"));
    const expected = z.string().optional().parse(formData.get("_updated_at") ?? undefined);
    let raw: unknown;
    try {
      raw = JSON.parse(String(formData.get("blocks") ?? "[]"));
    } catch {
      return fail("The content couldn't be read. Reload and try again.");
    }
    if (!Array.isArray(raw) || raw.length > 200) return fail("Too many blocks (200 at most).");
    const { blocks, invalidCount } = parseContent(raw);
    if (invalidCount) {
      const bad = raw.map((b, i) => ({ i, ok: parseContent([b]).invalidCount === 0 })).filter((x) => !x.ok).map((x) => x.i + 1);
      return fail(`Block${bad.length > 1 ? "s" : ""} ${bad.join(", ")} ${bad.length > 1 ? "are" : "is"} incomplete or invalid (for example a missing alt text, an empty field or a non-https address). Fix ${bad.length > 1 ? "them" : "it"} before saving.`);
    }
    const t = BLOCK_TARGETS[target];
    if (target === "exercise" && !blocks.length) return fail("A SQL challenge needs instructions.");
    return (await updateIfUnchanged(t.table, id, expected, { [t.column]: blocks })) ?? done(`Saved ${blocks.length} block${blocks.length === 1 ? "" : "s"}.`);
  });
}
