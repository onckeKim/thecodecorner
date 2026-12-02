"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

import { adminAction, AdminInputError, fail, must, ok, one, type ActionResult } from "./guard";
import { checkbox, guardPublishedSlug, optNumber, optText, parseForm, reqNumber, reqText, resolveSlug, updateIfUnchanged, uuidOrNull } from "./forms";

const done = (message: string, redirectTo?: string) => {
  revalidatePath("/", "layout");
  return ok(message, redirectTo ? { redirectTo } : {});
};
const PROJECT_TYPES = ["excel", "power_bi", "sql", "python", "data_engineering", "web_development", "cybersecurity", "cloud", "ai"] as const;
const lines = (v: string | null) => (v ?? "").split("\n").map((x) => x.trim()).filter(Boolean);

const projectSchema = z.object({
  id: uuidOrNull.optional(),
  _updated_at: z.string().optional(),
  confirm_slug: checkbox.optional(),
  path_id: z.uuid("Choose a learning path"),
  lesson_id: uuidOrNull,
  kind: z.enum(["practical", "capstone"]),
  project_type: z.enum(PROJECT_TYPES),
  title: reqText(160, "A title"),
  slug: optText(80),
  summary: optText(600),
  level: z.preprocess((v) => (v === "" ? null : v), z.enum(["beginner", "intermediate", "advanced"]).nullable()),
  estimated_hours: optNumber(0.5, 500),
  estimated_hours_max: optNumber(1, 500, true),
  learning_objectives: optText(4000),
  pass_mark_percent: reqNumber(1, 100),
  max_submissions: optNumber(1, 50, true),
  required_for_completion: checkbox,
  portfolio_eligible: checkbox,
  insight_prompt: optText(1000),
  insight_required: checkbox,
  insight_min_chars: optNumber(0, 5000, true),
  recommendations_prompt: optText(1000),
  recommendations_required: checkbox,
  recommendations_min_chars: optNumber(0, 5000, true),
  dataset_version: z.preprocess((v) => (typeof v === "string" ? v.trim() : v), z.string().regex(/^([a-z0-9]+(-[a-z0-9]+)*)?$/, "Lowercase letters, numbers and hyphens, e.g. mzansi-commerce-v2").transform((v) => v || null)),
  declaration_text: z.preprocess((v) => (typeof v === "string" ? v.trim() : v), z.string().max(1000).refine((v) => !v || v.length >= 10, "At least 10 characters").transform((v) => v || null)),
});

export async function saveProjectAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parseForm(projectSchema, formData);
    const slug = resolveSlug(f.slug, f.title);
    if (f.estimated_hours && f.estimated_hours_max && f.estimated_hours_max < f.estimated_hours) throw new AdminInputError("Check the highlighted fields.", { estimated_hours_max: "The maximum must be at least the estimate." });
    if (f.kind === "capstone" && !f.declaration_text) throw new AdminInputError("Check the highlighted fields.", { declaration_text: "A capstone needs a learner declaration." });
    const supabase = await createClient();
    if (f.lesson_id) {
      const l = one(await supabase.from("lessons").select("completion_type").eq("id", f.lesson_id).maybeSingle());
      if (l.completion_type !== "project") throw new AdminInputError("Check the highlighted fields.", { lesson_id: "Choose a lesson that is completed by project (change the lesson's completion type first)." });
    }
    const payload = {
      path_id: f.path_id, lesson_id: f.lesson_id, kind: f.kind, project_type: f.project_type, title: f.title, slug, summary: f.summary, level: f.level,
      estimated_hours: f.estimated_hours, estimated_hours_max: f.estimated_hours_max, learning_objectives: lines(f.learning_objectives), pass_mark_percent: f.pass_mark_percent,
      max_submissions: f.max_submissions, required_for_completion: f.required_for_completion, portfolio_eligible: f.portfolio_eligible, insight_prompt: f.insight_prompt,
      insight_required: f.insight_required, insight_min_chars: f.insight_min_chars ?? 0, recommendations_prompt: f.recommendations_prompt, recommendations_required: f.recommendations_required,
      recommendations_min_chars: f.recommendations_min_chars ?? 0, dataset_version: f.dataset_version, declaration_text: f.declaration_text,
    };
    if (!f.id) {
      const row = one(await supabase.from("projects").insert(payload).select("id").single());
      return done("Project created as a draft. Add the brief, deliverables and rubric next.", `/admin/projects/${row.id}`);
    }
    const cur = one(await supabase.from("projects").select("slug, status, dataset_version").eq("id", f.id).single());
    guardPublishedSlug(cur, slug, !!f.confirm_slug);
    return (await updateIfUnchanged("projects", f.id, f._updated_at, payload)) ?? done(cur.status === "published" && cur.dataset_version !== f.dataset_version
      ? "Saved. New drafts use the new dataset version; existing submissions keep the version they were made with." : "Saved.");
  });
}

const CHILD = {
  requirement: { table: "project_requirements" },
  deliverable: { table: "project_deliverables" },
  criterion: { table: "project_rubric_criteria" },
  critical: { table: "project_critical_requirements" },
} as const;
type ChildKind = keyof typeof CHILD;

const childSchemas = {
  requirement: z.object({ section: reqText(80, "A section"), title: reqText(300, "A title"), description: optText(2000), is_required: checkbox, criterion_id: uuidOrNull }),
  deliverable: z.object({
    key: z.string().trim().regex(/^[a-z0-9_]{1,40}$/, "Lowercase letters, numbers and underscores, e.g. excel_workbook"),
    title: reqText(160, "A title"), description: optText(1000), is_required: checkbox,
    allowed_extensions: z.string().trim().min(1, "List at least one file type").transform((v) => v.split(/[\s,]+/).map((x) => x.replace(/^\./, "").toLowerCase()).filter(Boolean)),
    max_size_mb: reqNumber(1, 50, false), max_files: reqNumber(1, 10),
  }),
  criterion: z.object({ title: reqText(160, "A title"), description: optText(2000), max_points: reqNumber(1, 1000), min_points: optNumber(0, 1000, true) }),
  critical: z.object({ title: reqText(300, "A title"), description: optText(1000) }),
};

/** Adds or edits one requirement / deliverable / rubric criterion / critical requirement. */
export async function saveProjectChildAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const kind = z.enum(["requirement", "deliverable", "criterion", "critical"]).parse(formData.get("kind")) as ChildKind;
    const projectId = z.uuid().parse(formData.get("project_id"));
    const id = uuidOrNull.optional().parse(formData.get("id") ?? undefined);
    const f = parseForm(childSchemas[kind], formData) as Record<string, unknown>;
    const supabase = await createClient();
    let payload: Record<string, unknown> = { ...f };
    if (kind === "deliverable") {
      const exts = f.allowed_extensions as string[];
      const known = (must(await supabase.from("project_file_types").select("extension")) ?? []).map((r) => r.extension);
      const bad = exts.filter((e) => !known.includes(e));
      if (bad.length) throw new AdminInputError("Check the highlighted fields.", { allowed_extensions: `Not an accepted project file type: ${bad.map((b) => `.${b}`).join(", ")}. Allowed: ${known.map((k) => `.${k}`).join(", ")}.` });
      payload = { key: f.key, title: f.title, description: f.description, is_required: f.is_required, allowed_extensions: exts, max_size_bytes: Math.round(Number(f.max_size_mb) * 1024 * 1024), max_files: f.max_files };
    }
    if (kind === "criterion" && f.min_points != null && Number(f.min_points) > Number(f.max_points)) throw new AdminInputError("Check the highlighted fields.", { min_points: "The minimum can't exceed the maximum." });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const table = supabase.from(CHILD[kind].table as any) as any;
    if (id) must(await table.update(payload).eq("id", id).eq("project_id", projectId).select("id"));
    else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const last = must(await (supabase.from(CHILD[kind].table as any) as any).select("sort_order").eq("project_id", projectId).order("sort_order", { ascending: false }).limit(1)) as { sort_order: number }[];
      must(await table.insert({ ...payload, project_id: projectId, sort_order: (last?.[0]?.sort_order ?? 0) + 10 }).select("id"));
    }
    return done(id ? "Saved." : "Added.");
  });
}

/**
 * Removes a child row. A published project stays valid: the last rubric criterion, required
 * deliverable or capstone critical requirement can't be removed, and deliverables with uploaded
 * files are protected by the database. Past reviews keep their own copy of scores and checks.
 */
export async function deleteProjectChildAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const kind = z.enum(["requirement", "deliverable", "criterion", "critical"]).parse(formData.get("kind")) as ChildKind;
    const id = z.uuid().parse(formData.get("id"));
    const projectId = z.uuid().parse(formData.get("project_id"));
    const supabase = await createClient();
    const p = one(await supabase.from("projects").select("status, kind").eq("id", projectId).single());
    if (p.status === "published" && kind !== "requirement") {
      // Keep a published project valid: refuse removing the last criterion / required deliverable / capstone critical requirement.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const others = (must(await (supabase.from(CHILD[kind].table as any) as any).select("*").eq("project_id", projectId).neq("id", id)) ?? []) as { id: string; is_required?: boolean }[];
      const left = kind === "deliverable" ? others.filter((o) => o.is_required).length : others.length;
      if (left === 0 && (kind !== "critical" || p.kind === "capstone")) {
        return fail(`This is the last ${kind === "criterion" ? "rubric criterion" : kind === "deliverable" ? "required deliverable" : "critical requirement"} of a published project. Add another first, or unpublish the project.`);
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    must(await (supabase.from(CHILD[kind].table as any) as any).delete().eq("id", id).eq("project_id", projectId).select("id"));
    return done("Removed.");
  });
}

export async function saveReviewGuideAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parseForm(z.object({ project_id: z.uuid(), notes: reqText(20000, "Reviewer notes") }), formData);
    const supabase = await createClient();
    must(await supabase.from("project_review_guides").upsert({ project_id: f.project_id, notes: f.notes }).select("project_id"));
    return done("Reviewer guide saved.");
  });
}
