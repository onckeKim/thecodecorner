"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

import { adminAction, AdminInputError, fail, must, ok, one, type ActionResult } from "./guard";
import { checkbox, optText, parseForm, reqNumber, reqText, resolveSlug, updateIfUnchanged, uuidOrNull } from "./forms";

const done = (message: string, redirectTo?: string) => {
  revalidatePath("/", "layout");
  return ok(message, redirectTo ? { redirectTo } : {});
};

/** Changes an XP rule for future awards only (existing transactions are never rewritten). */
export async function saveXpRuleAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parseForm(z.object({ id: z.uuid(), xp_amount: reqNumber(0, 100000), enabled: checkbox, description: reqText(200, "A description"), _updated_at: z.string().optional() }), formData);
    return (await updateIfUnchanged("xp_rules", f.id, f._updated_at, { xp_amount: f.xp_amount, enabled: f.enabled, description: f.description }))
      ?? done("Rule saved. It applies to completions from now on; XP already awarded is unchanged.");
  });
}

/** Saves the whole level table at once (admin_save_levels: validated as a whole, one audit entry). */
export async function saveLevelsAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const levels: { level: number; title: string; min_xp: number }[] = [];
    for (let i = 1; i <= 30; i++) {
      const title = String(formData.get(`title_${i}`) ?? "").trim();
      const raw = String(formData.get(`min_${i}`) ?? "").trim();
      if (!title && !raw) continue;
      const min = Number(raw);
      if (!title || title.length > 60) throw new AdminInputError(`Level ${i} needs a title (up to 60 characters).`, { [`title_${i}`]: "Required" });
      if (!Number.isInteger(min) || min < 0) throw new AdminInputError(`Level ${i} needs a whole, non-negative XP threshold.`, { [`min_${i}`]: "Whole number ≥ 0" });
      levels.push({ level: i, title, min_xp: min });
    }
    if (!levels.length) return fail("At least one level is required.");
    if (levels.some((l, i) => l.level !== i + 1)) return fail("Levels must be numbered 1, 2, 3… without gaps.");
    if (levels[0]!.min_xp !== 0) return fail("Level 1 must start at 0 XP.");
    if (levels.some((l, i) => i > 0 && l.min_xp <= levels[i - 1]!.min_xp)) return fail("Each level needs more XP than the one before.");
    const supabase = await createClient();
    must(await supabase.rpc("admin_save_levels", { p_levels: levels }));
    return done("Levels saved. Learners' levels are recalculated from their XP automatically.");
  });
}

const CRITERIA = ["event_count", "streak_days", "active_days_in_week"] as const;
const EVENTS = ["lesson_completed", "quiz_passed", "sql_challenge_passed", "module_completed", "course_completed", "project_passed", "capstone_passed", "path_completed"] as const;
const achievementSchema = z.object({
  id: uuidOrNull.optional(),
  _updated_at: z.string().optional(),
  title: reqText(80, "A name"),
  slug: optText(80),
  description: optText(300),
  icon: optText(8),
  category: z.enum(["Learning", "Assessments", "SQL", "Projects", "Consistency", "Milestones"]),
  badge_reference: optText(80),
  criteria_type: z.enum(CRITERIA),
  event: z.preprocess((v) => (v === "" ? undefined : v), z.enum(EVENTS).optional()),
  scope: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^(project|course|path):[a-z0-9-]+$/).optional()),
  threshold: reqNumber(1, 1000),
});

/** Structured criteria only (never code); the database re-checks the supported shapes. */
export async function saveAchievementAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parseForm(achievementSchema, formData);
    const slug = resolveSlug(f.slug, f.title);
    let criteria: Record<string, string | number>;
    if (f.criteria_type === "event_count") {
      if (!f.event) throw new AdminInputError("Check the highlighted fields.", { event: "Choose what is counted." });
      criteria = { type: "event_count", event: f.event, threshold: f.threshold };
      if (f.scope) {
        const [kind, s] = f.scope.split(":") as [string, string];
        const expected = { project: ["project_passed", "capstone_passed"], course: ["course_completed"], path: ["path_completed"] }[kind] ?? [];
        if (!expected.includes(f.event)) throw new AdminInputError("Check the highlighted fields.", { scope: `A ${kind} can only be used with ${expected.join(" / ")}.` });
        criteria[kind] = s;
      }
    } else if (f.criteria_type === "streak_days") {
      if (f.threshold < 2 || f.threshold > 365) throw new AdminInputError("Check the highlighted fields.", { threshold: "A streak needs 2–365 days." });
      criteria = { type: "streak_days", threshold: f.threshold };
    } else {
      if (f.threshold < 2 || f.threshold > 7) throw new AdminInputError("Check the highlighted fields.", { threshold: "Use 2–7 active days in a week." });
      criteria = { type: "active_days_in_week", threshold: f.threshold };
    }
    const payload = { title: f.title, slug, description: f.description, icon: f.icon, category: f.category, badge_reference: f.badge_reference ?? slug, criteria, xp_reward: 0 };
    const supabase = await createClient();
    if (!f.id) {
      const row = one(await supabase.from("achievements").insert({ ...payload, status: "draft" }).select("id").single());
      return done("Achievement created as a draft. Publish it to start awarding it.", `/admin/achievements/${row.id}`);
    }
    return (await updateIfUnchanged("achievements", f.id, f._updated_at, payload)) ?? done("Saved. New criteria apply from the learner's next completion; badges already earned are kept.");
  });
}
