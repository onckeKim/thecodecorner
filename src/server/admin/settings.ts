import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";

/** Non-secret platform settings (secrets stay in environment variables, never here). */
export type PlatformSettings = {
  enforcePrerequisites: boolean; rewardTimezone: string; certificateIssuer: string; supportEmail: string;
  privacyPolicyUrl: string; termsUrl: string; deploymentEnvironment: "development" | "staging" | "production";
};

const httpsOrEmpty = (v: string) => (/^https:\/\/[^\s]+$/.test(v) ? v : "");

export const getPlatformSettings = cache(async (): Promise<PlatformSettings> => {
  const supabase = await createClient();
  const { data } = await supabase.from("platform_settings").select("key, value, updated_at");
  const v = new Map((data ?? []).map((r) => [r.key, r.value]));
  const str = (k: string, d: string) => (typeof v.get(k) === "string" && (v.get(k) as string).trim() ? (v.get(k) as string) : d);
  return {
    enforcePrerequisites: v.get("enforce_prerequisites") !== false,
    rewardTimezone: str("reward_timezone", "Africa/Johannesburg"),
    certificateIssuer: str("certificate_issuer_name", "The Code Corner"),
    supportEmail: str("support_email", ""),
    privacyPolicyUrl: httpsOrEmpty(str("privacy_policy_url", "")),
    termsUrl: httpsOrEmpty(str("terms_url", "")),
    deploymentEnvironment: (["development", "staging", "production"] as const).find((e) => e === v.get("deployment_environment")) ?? "development",
  };
});
