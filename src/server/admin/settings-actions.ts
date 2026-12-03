"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

import { adminAction, AdminInputError, must, ok, type ActionResult } from "./guard";
import { checkbox, parseForm } from "./forms";

/** Saves non-secret platform settings (each change is audited by the settings table trigger). */
export async function saveSettingsAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async (viewer) => {
    const f = parseForm(z.object({
      enforce_prerequisites: checkbox,
      reward_timezone: z.string().trim().min(1).max(64),
      certificate_issuer_name: z.string().trim().min(2, "Enter the issuer name").max(120),
      support_email: z.string().trim().max(200).refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter a valid email address or leave it empty"),
      privacy_policy_url: z.string().trim().max(500).refine((v) => !v || /^https:\/\/[^\s]+$/.test(v), "Enter an https:// address or leave it empty"),
      terms_url: z.string().trim().max(500).refine((v) => !v || /^https:\/\/[^\s]+$/.test(v), "Enter an https:// address or leave it empty"),
      deployment_environment: z.enum(["development", "staging", "production"]),
    }), formData);
    if (!Intl.supportedValuesOf("timeZone").includes(f.reward_timezone) && f.reward_timezone !== "UTC") {
      throw new AdminInputError("Check the highlighted fields.", { reward_timezone: "Choose a time zone from the list." });
    }
    const supabase = await createClient();
    const current = new Map(((must(await supabase.from("platform_settings").select("key, value")) ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]));
    const next: Record<string, unknown> = {
      enforce_prerequisites: f.enforce_prerequisites, reward_timezone: f.reward_timezone, certificate_issuer_name: f.certificate_issuer_name, support_email: f.support_email,
      privacy_policy_url: f.privacy_policy_url, terms_url: f.terms_url, deployment_environment: f.deployment_environment,
    };
    let changed = 0;
    for (const [key, value] of Object.entries(next)) {
      if (JSON.stringify(current.get(key)) === JSON.stringify(value)) continue;
      must(await supabase.from("platform_settings").update({ value: value as never, updated_by: viewer.id }).eq("key", key).select("key"));
      changed++;
    }
    revalidatePath("/", "layout");
    return ok(changed ? `Saved ${changed} setting${changed === 1 ? "" : "s"}.` : "No changes.");
  });
}
