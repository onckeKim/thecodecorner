import "server-only";

import { cache } from "react";

import { localDay } from "@/lib/rewards/streak";
import { DEFAULT_LEVELS, levelProgress, safeXp, type LevelDefinition, type LevelProgress } from "@/lib/rewards/levels";
import { createClient } from "@/lib/supabase/server";
import { DataAccessError } from "@/server/curriculum/service";
import type { RewardNotificationKind } from "@/types/database";
import { logEvent } from "@/server/observability/log";

/**
 * Rewards read model for the signed-in learner. XP, learning days, achievements and
 * certificates are written only by the database reward engine (rewards_sync, run by triggers
 * on the authoritative completion records); this service reads them and can ask the database
 * to retry the learner's own pending events (sync_my_rewards). Nothing here awards anything.
 */
export type RewardSummary = {
  totalXp: number;
  level: LevelProgress;
  currentStreak: number;
  longestStreak: number;
  lastActivityDate: string | null;
  /** Today's date in the reward time zone (YYYY-MM-DD). */
  today: string;
  timeZone: string;
  /** Days this week (Mon–Sun, reward time zone) with qualifying activity. */
  weekDays: string[];
  achievementsEarned: number;
  pendingEvents: number;
};

type SummaryJson = {
  total_xp?: number; current_streak?: number; longest_streak?: number; last_activity_date?: string | null; today?: string;
  timezone?: string; week_days?: string[]; achievements_earned?: number; pending_events?: number;
};

export const getLevels = cache(async (): Promise<LevelDefinition[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("xp_levels").select("level, title, min_xp").order("min_xp");
  if (error || !data?.length) return DEFAULT_LEVELS;
  return data.map((l) => ({ level: l.level, title: l.title, minXp: l.min_xp }));
});

async function readSummary(): Promise<SummaryJson> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_reward_summary");
  if (error) throw new DataAccessError("your rewards", error);
  return (data ?? {}) as SummaryJson;
}

/**
 * Reward summary. If the learner has events that are still pending (e.g. a temporary failure
 * while completing something), they are retried first; completed work is never undone.
 */
export const getRewardSummary = cache(async (options: { retryPending?: boolean } = {}): Promise<RewardSummary> => {
  let s = await readSummary();
  if (options.retryPending !== false && (s.pending_events ?? 0) > 0) {
    const supabase = await createClient();
    const { error } = await supabase.rpc("sync_my_rewards");
    if (!error) s = await readSummary();
    else logEvent("error", "rewards.retry_failed", { code: error.code });
  }
  const levels = await getLevels();
  const totalXp = safeXp(s.total_xp);
  return {
    totalXp,
    level: levelProgress(totalXp, levels),
    currentStreak: Math.max(0, s.current_streak ?? 0),
    longestStreak: Math.max(0, s.longest_streak ?? 0),
    lastActivityDate: s.last_activity_date ?? null,
    today: s.today ?? new Date().toISOString().slice(0, 10),
    timeZone: s.timezone ?? "Africa/Johannesburg",
    weekDays: Array.isArray(s.week_days) ? s.week_days : [],
    achievementsEarned: Math.max(0, s.achievements_earned ?? 0),
    pendingEvents: Math.max(0, s.pending_events ?? 0),
  };
});

/** Re-derives the learner's rewards from their own completion records (idempotent). */
export async function syncMyRewards(): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("sync_my_rewards");
  if (error) logEvent("error", "rewards.sync_failed", { code: error.code });
}

export type XpEntry = { id: string; amount: number; description: string | null; awardedAt: string; kind: "award" | "adjustment" };

export const getXpHistory = cache(async (userId: string, limit = 10): Promise<XpEntry[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("xp_transactions")
    .select("id, amount, description, awarded_at, transaction_type")
    .eq("user_id", userId)
    .order("awarded_at", { ascending: false })
    .limit(limit);
  if (error) throw new DataAccessError("your XP history", error);
  return (data ?? []).map((x) => ({ id: x.id, amount: x.amount, description: x.description, awardedAt: x.awarded_at, kind: x.transaction_type }));
});

export type RewardNotification = { id: string; kind: RewardNotificationKind; title: string; body: string | null; createdAt: string };

/** Unseen in-platform reward messages (newest first). Marked seen once shown. */
export const getUnseenNotifications = cache(async (userId: string, limit = 12): Promise<RewardNotification[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("reward_notifications")
    .select("id, kind, title, body, created_at")
    .eq("user_id", userId)
    .is("seen_at", null)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    logEvent("error", "rewards.notifications_unavailable", { code: error.code });
    return [];
  }
  return (data ?? []).map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, createdAt: n.created_at }));
});

/** Counts of this week's qualifying completions (Mon–Sun in the reward time zone). */
export const getWeekActivity = cache(async (userId: string, weekStartDate: string, timeZone: string) => {
  const supabase = await createClient();
  const since = new Date(Date.parse(`${weekStartDate}T00:00:00Z`) - 86_400_000).toISOString(); // a day of slack for the zone offset
  const { data, error } = await supabase
    .from("reward_events")
    .select("event_type, occurred_at")
    .eq("user_id", userId)
    .gte("occurred_at", since)
    .in("event_type", ["lesson_completed", "quiz_passed", "sql_challenge_passed", "project_passed", "capstone_passed"]);
  if (error) throw new DataAccessError("this week's activity", error);
  const counts = { lessons: 0, quizzes: 0, challenges: 0, projects: 0 };
  for (const e of data ?? []) {
    if (localDay(new Date(e.occurred_at), timeZone) < weekStartDate) continue;
    if (e.event_type === "lesson_completed") counts.lessons += 1;
    else if (e.event_type === "quiz_passed") counts.quizzes += 1;
    else if (e.event_type === "sql_challenge_passed") counts.challenges += 1;
    else counts.projects += 1;
  }
  return counts;
});
