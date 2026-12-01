import type { Metadata } from "next";

import { AchievementBadge } from "@/components/rewards/achievement-badge";
import { formatXp, LevelProgress } from "@/components/rewards/level-progress";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { formatDate } from "@/lib/utils";
import { ACHIEVEMENT_CATEGORIES, getAchievements } from "@/server/achievements/service";
import { requireOnboardedViewer } from "@/server/auth/session";
import { getRewardSummary, getXpHistory, syncMyRewards } from "@/server/rewards/service";

export const metadata: Metadata = { title: "Achievements" };

/**
 * Achievement history: every published badge (earned with its date and what earned it, or
 * locked with its requirement), the learner's level and streak, and recent XP from the ledger.
 */
export default async function AchievementsPage() {
  const viewer = await requireOnboardedViewer();
  // Re-derive from the learner's own completion records first (idempotent; awards nothing twice).
  await syncMyRewards();
  const [achievements, rewards, history] = await Promise.all([
    getAchievements(viewer.id),
    getRewardSummary({ retryPending: false }),
    getXpHistory(viewer.id, 10),
  ]);
  const earned = achievements.filter((a) => a.earnedAt).length;
  const categories = ACHIEVEMENT_CATEGORIES.map((c) => ({ name: c, items: achievements.filter((a) => a.category === c) })).filter((c) => c.items.length);

  return (
    <div className="site-container py-12">
      <PageHeader eyebrow="Achievements" title="Achievements" description={`You’ve earned ${earned} of ${achievements.length} badges.`} />

      <section aria-label="Your rewards summary" className="mb-10 grid gap-4 sm:grid-cols-3">
        <StatCard value={formatXp(rewards.totalXp)} label="Total XP" />
        <StatCard value={`Level ${rewards.level.level}`} label={rewards.level.title} />
        <StatCard value={`${rewards.currentStreak} ${rewards.currentStreak === 1 ? "day" : "days"}`} label={`Current streak · longest ${rewards.longestStreak}`} />
        <div className="card sm:col-span-3">
          <LevelProgress level={rewards.level} />
          <p className="mt-3 text-xs text-muted">
            XP, levels and badges track your activity on The Code Corner. They are not professional qualifications. Streak days
            are counted in South African time (Africa/Johannesburg) when you complete a lesson or pass a quiz, SQL challenge or project.
          </p>
        </div>
      </section>

      {categories.length ? (
        <div className="grid gap-10">
          {categories.map((c) => (
            <section key={c.name} aria-labelledby={`cat-${c.name}`}>
              <h2 id={`cat-${c.name}`} className="mb-4 text-xl">
                {c.name} <span className="font-code text-sm text-subtle">{c.items.filter((a) => a.earnedAt).length}/{c.items.length}</span>
              </h2>
              <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
                {c.items.map((a) => (
                  <li key={a.id}><AchievementBadge achievement={a} /></li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <EmptyState title="No achievements available yet" />
      )}

      <section aria-labelledby="xp-history" className="mt-12">
        <h2 id="xp-history" className="mb-4 text-xl">Recent XP</h2>
        {history.length ? (
          <ul className="card m-0 grid list-none gap-0 p-0">
            {history.map((x, i) => (
              <li key={x.id} className={`flex flex-wrap items-baseline justify-between gap-2 px-5 py-3 ${i ? "border-t border-line" : ""}`}>
                <span className="text-sm">{x.description ?? (x.kind === "adjustment" ? "Adjustment" : "XP")}</span>
                <span className="font-code text-sm">
                  <b className={x.amount < 0 ? "text-error" : "text-success"}>{x.amount > 0 ? "+" : ""}{x.amount} XP</b>
                  <span className="text-subtle"> · {formatDate(x.awardedAt)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Complete your first lesson to earn XP.</p>
        )}
      </section>
    </div>
  );
}
