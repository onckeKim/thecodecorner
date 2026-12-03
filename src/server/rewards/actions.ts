"use server";

import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/server/auth/session";
import { logEvent } from "@/server/observability/log";

/** Marks the signed-in learner's reward notifications as seen (only their own: RLS + auth.uid()). */
export async function markRewardNotificationsSeen(ids: string[]): Promise<void> {
  const parsed = z.array(z.uuid()).max(50).safeParse(ids);
  if (!parsed.success || !parsed.data.length) return;
  if (!(await getViewer())) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_reward_notifications_seen", { p_ids: parsed.data });
  if (error) logEvent("error", "rewards.mark_seen_failed", { code: error.code });
}
