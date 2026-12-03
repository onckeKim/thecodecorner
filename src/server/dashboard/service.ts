import "server-only";

import { getAssessmentActivity } from "@/server/assessment/service";
import { getChallengeActivity } from "@/server/sql/service";
import { getProjectActivity } from "@/server/projects/service";
import { getPathOutline } from "@/server/curriculum/service";
import { getLearnerPlan } from "@/server/onboarding/service";
import { getProfile } from "@/server/profile/service";
import { computePathProgress } from "@/server/progress/compute";
import { dashboardMessage, recentActivity, weekStart, weeklySummary, type ActivityItem, type WeeklySummary } from "@/server/progress/insights";
import { getCourseCompletionTimes, getLessonRecords, getPrimaryEnrolment } from "@/server/progress/service";
import { getEnforcePrerequisites } from "@/server/curriculum/service";
import { latestAchievement, type AchievementView } from "@/server/achievements/service";
import { getRewardSummary, getWeekActivity, type RewardSummary } from "@/server/rewards/service";

import type { Enrolment, PathOutline, PathProgress, Viewer } from "@/types/domain";
import { logEvent } from "@/server/observability/log";

/**
 * Builds everything the learner dashboard shows, for the signed-in viewer only.
 * The learner is identified by the server session (viewer.id); nothing comes from the URL.
 *
 * Data sources
 *   enrolment         enrolments (restored via ensure_default_enrolment() if missing)
 *   path & roadmap    learning_paths / courses / modules / lessons (published, ordered)
 *   progress          lesson_progress (+ computePathProgress)
 *   recent activity   lesson_progress timestamps, course_progress.completed_at, enrolled_at,
 *                     latest submitted assessment attempt per assessment, project submissions
 *                     and their review outcomes
 *   weekly target     learner_preferences.weekly_target_id → weekly_learning_targets
 *   time zone         profiles.timezone (reward days use the platform reward time zone)
 *   rewards           get_reward_summary() (XP ledger, learning days, achievements), reward_events
 */
export type DashboardData =
  | { kind: "no_enrolment"; reason: "not_onboarded" | "no_default_path" | "withdrawn" | "recovery_failed" }
  | { kind: "no_curriculum"; pathTitle: string | null }
  | {
      kind: "ok";
      path: PathOutline;
      enrolment: Enrolment;
      recovered: boolean;
      progress: PathProgress;
      weekly: WeeklySummary;
      weeklyLabel: string | null;
      goal: string | null;
      level: string | null;
      activity: ActivityItem[];
      message: string;
      rewards: RewardSummary | null;
      latestAchievement: AchievementView | null;
    };

export async function getDashboardData(viewer: Viewer, now = new Date()): Promise<DashboardData> {
  // Rewards don't depend on the enrolment, so they load alongside it instead of after it.
  // Rewards are motivational extras: if they can't be read, the dashboard still works.
  const rewardsP = getRewardSummary().catch((e) => { logEvent("error", "dashboard.rewards_unavailable", { detail: e instanceof Error ? e.message : "unknown" }); return null; });
  const recentP = latestAchievement(viewer.id).catch(() => null);
  const primary = await getPrimaryEnrolment(viewer);
  if (primary.kind === "missing") return { kind: "no_enrolment", reason: primary.reason };

  // Batched: outline, progress records, completion times, plan, profile and settings.
  const [path, records, completions, plan, profile, enforce, assessments, challenges, projects] = await Promise.all([
    getPathOutline(primary.pathSlug),
    getLessonRecords(viewer.id),
    getCourseCompletionTimes(viewer.id),
    getLearnerPlan(viewer.id),
    getProfile(viewer.id),
    getEnforcePrerequisites(),
    getAssessmentActivity(viewer.id),
    getChallengeActivity(viewer.id),
    getProjectActivity(viewer.id),
  ]);

  if (!path || !path.courses.some((c) => c.modules.some((m) => m.lessons.length))) {
    return { kind: "no_curriculum", pathTitle: path?.title ?? null };
  }

  const progress = computePathProgress(path, records, { enforcePrerequisites: enforce, bypassLocks: viewer.isAdmin });
  const pathLessonIds = new Set(path.courses.flatMap((c) => c.modules.flatMap((m) => m.lessons.map((l) => l.id))));
  const pathRecords = [...records.entries()].filter(([id]) => pathLessonIds.has(id)).map(([, r]) => r);
  const [rewards, recent] = await Promise.all([rewardsP, recentP]);
  const activity = rewards
    ? await getWeekActivity(viewer.id, weekStart(now, rewards.timeZone), rewards.timeZone).catch(() => null)
    : null;
  const weekly = rewards && activity
    ? weeklySummary(pathRecords, { now, timeZone: rewards.timeZone, targetDays: plan.weeklyTargetDays, qualifying: { days: rewards.weekDays, activity } })
    : weeklySummary(pathRecords, { now, timeZone: profile?.timezone ?? "UTC", targetDays: plan.weeklyTargetDays });

  return {
    kind: "ok",
    path,
    enrolment: primary.enrolment,
    recovered: primary.recovered,
    progress,
    weekly,
    weeklyLabel: plan.weekly,
    goal: plan.goal,
    level: plan.level,
    activity: recentActivity(path, records, {
      enrolledAt: primary.enrolment.enrolledAt,
      // The completion time recorded by the database, shown only while the path is actually complete.
      pathCompletedAt: progress.isComplete ? primary.enrolment.completedAt : null,
      courseCompletedAt: completions, assessments, challenges, projects, limit: 5 }),
    message: dashboardMessage(progress, weekly, path),
    rewards,
    latestAchievement: recent,
  };
}
