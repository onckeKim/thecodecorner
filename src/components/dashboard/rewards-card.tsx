import Link from "next/link";

import { formatXp, LevelProgress } from "@/components/rewards/level-progress";
import { streakMessage } from "@/lib/rewards/streak";
import { routes } from "@/lib/routes";
import type { AchievementView } from "@/server/achievements/service";
import type { RewardSummary } from "@/server/rewards/service";

/** XP, level, streak and the latest badge. Motivational only; learning progress lives elsewhere. */
export function RewardsCard({ rewards, latest }: { rewards: RewardSummary; latest: AchievementView | null }) {
  const streak = { current: rewards.currentStreak, longest: rewards.longestStreak, lastActivityDate: rewards.lastActivityDate };
  return (
    <section aria-labelledby="rewards-heading" className="card grid content-start gap-4">
      <div>
        <span className="eyebrow">Rewards</span>
        <h2 id="rewards-heading" className="text-lg">Your XP and streak</h2>
      </div>
      <dl className="m-0 grid grid-cols-2 gap-3">
        <div>
          <dt className="text-xs text-muted">Total XP</dt>
          <dd className="m-0 font-display text-2xl font-semibold" data-testid="total-xp">{formatXp(rewards.totalXp)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Learning streak</dt>
          <dd className="m-0 font-display text-2xl font-semibold" data-testid="current-streak">
            {rewards.currentStreak} {rewards.currentStreak === 1 ? "day" : "days"}
          </dd>
        </div>
      </dl>
      <LevelProgress level={rewards.level} />
      <p className="text-sm text-muted">{streakMessage(streak, rewards.today)}</p>
      {latest && (
        <p className="text-sm">
          <span className="text-muted">Latest badge: </span>
          <span aria-hidden="true">{latest.icon} </span>
          <b>{latest.title}</b>
        </p>
      )}
      <Link className="link text-sm" href={routes.achievements}>View achievements</Link>
    </section>
  );
}
