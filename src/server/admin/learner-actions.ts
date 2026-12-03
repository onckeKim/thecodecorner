"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

import { adminAction, fail, must, ok, type ActionResult } from "./guard";

/**
 * Consequential learner operations. Each one calls a SECURITY DEFINER database function that
 * re-checks the admin role, requires a reason, validates the change and writes the audit entry
 * in the same transaction, so a crafted request can't skip any of it.
 */
const reason = z.string().trim().min(10, "Give a reason of at least 10 characters").max(1000);
const parse = <T extends z.ZodTypeAny>(s: T, fd: FormData): z.infer<T> | string => {
  const r = s.safeParse(Object.fromEntries(fd));
  return r.success ? r.data : r.error.issues[0]?.message ?? "Invalid request.";
};
const refresh = (userId: string) => revalidatePath(`/admin/learners/${userId}`);

export async function correctProgressAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parse(z.object({ user_id: z.uuid(), lesson_id: z.uuid("Choose a lesson"), correction: z.enum(["complete", "reset"]), reason }), formData);
    if (typeof f === "string") return fail(f);
    const supabase = await createClient();
    const r = must(await supabase.rpc("admin_correct_lesson_progress", { p_user_id: f.user_id, p_lesson_id: f.lesson_id, p_action: f.correction, p_reason: f.reason })) as
      { course_percent_before: number | null; course_percent_after: number | null; enrolment_reopened: boolean; active_certificate: boolean };
    refresh(f.user_id);
    const notes = [
      `Course progress ${r.course_percent_before ?? 0}% → ${r.course_percent_after ?? 0}%.`,
      r.enrolment_reopened ? "The path was no longer complete, so the enrolment was reopened." : "",
      f.correction === "reset" && r.active_certificate ? "The learner still holds an active certificate for this path: review it under Certificates." : "",
      f.correction === "reset" ? "XP already awarded stays in the ledger; adjust XP separately if it must be reversed." : "",
    ].filter(Boolean);
    return ok(`Correction recorded. ${notes.join(" ")}`);
  });
}

export async function setEnrolmentAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parse(z.object({ user_id: z.uuid(), path_id: z.uuid("Choose a path"), status: z.enum(["active", "withdrawn"]), reason }), formData);
    if (typeof f === "string") return fail(f);
    const supabase = await createClient();
    must(await supabase.rpc("admin_set_enrolment", { p_user_id: f.user_id, p_path_id: f.path_id, p_status: f.status, p_reason: f.reason }));
    refresh(f.user_id);
    return ok(f.status === "active" ? "Enrolment is active. Progress is unchanged." : "Enrolment withdrawn. All progress is kept.");
  });
}

export async function setRoleAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parse(z.object({ user_id: z.uuid(), role: z.enum(["admin", "reviewer"]), grant: z.enum(["true", "false"]), reason }), formData);
    if (typeof f === "string") return fail(f);
    const supabase = await createClient();
    must(await supabase.rpc("admin_set_user_role", { p_user_id: f.user_id, p_role: f.role, p_grant: f.grant === "true", p_reason: f.reason }));
    refresh(f.user_id);
    return ok(f.grant === "true" ? `The ${f.role} role was granted.` : `The ${f.role} role was removed. It takes effect on their next request.`);
  });
}

export async function adjustXpAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parse(z.object({
      user_id: z.uuid(),
      amount: z.preprocess((v) => Number(v), z.number().int("Whole numbers only").refine((n) => n !== 0, "The amount can't be 0").refine((n) => Math.abs(n) <= 100000, "Too large")),
      reason, confirm_large: z.string().optional(), request_id: z.uuid().optional(),
    }), formData);
    if (typeof f === "string") return fail(f);
    if (Math.abs(f.amount) >= 500 && f.confirm_large !== "on") return fail("Adjustments of 500 XP or more need the confirmation box ticked.");
    const supabase = await createClient();
    // request_id is issued with the form, so a double submission records one adjustment.
    must(await supabase.rpc("admin_adjust_xp", { p_user_id: f.user_id, p_amount: f.amount, p_reason: f.reason, p_request_id: f.request_id ?? null }));
    refresh(f.user_id);
    return ok(`Adjustment of ${f.amount > 0 ? "+" : ""}${f.amount} XP recorded as a new transaction.`);
  });
}

export async function setAchievementAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parse(z.object({ user_id: z.uuid(), achievement_id: z.uuid(), op: z.enum(["award", "revoke"]), reason }), formData);
    if (typeof f === "string") return fail(f);
    const supabase = await createClient();
    const args = { p_user_id: f.user_id, p_achievement_id: f.achievement_id, p_reason: f.reason };
    must(await (f.op === "award" ? supabase.rpc("admin_award_achievement", args) : supabase.rpc("admin_revoke_achievement", args)));
    refresh(f.user_id);
    return ok(f.op === "award" ? "Achievement awarded." : "Achievement revoked. The award stays on record and won't be re-awarded automatically.");
  });
}

/**
 * Privacy access request: returns everything stored about a learner as JSON (the database
 * function is admin-only and writes an audit entry with the reason). Uploaded files are listed
 * by name and storage path; their contents are exported separately (see the privacy runbook).
 */
export async function exportLearnerDataAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parse(z.object({ user_id: z.uuid(), reason }), formData);
    if (typeof f === "string") return fail(f);
    const supabase = await createClient();
    const data = must(await supabase.rpc("admin_export_learner_data", { p_user_id: f.user_id, p_reason: f.reason }));
    return { status: "success", message: "Export ready. The download should start automatically.", data: { json: JSON.stringify(data, null, 2), filename: `learner-${f.user_id}.json` } };
  });
}
