import Link from "next/link";

import { AchievementBadge } from "@/components/rewards/achievement-badge";
import { formatXp, LevelProgress } from "@/components/rewards/level-progress";
import { ProgressBar } from "@/components/ui/progress-bar";
import { routes } from "@/lib/routes";
import { formatDate } from "@/lib/utils";
import type { AchievementView, CertificateView } from "@/server/achievements/service";
import type { RewardSummary } from "@/server/rewards/service";

export type ProfilePath = {
  title: string;
  slug: string;
  percent: number;
  completedCourses: number;
  totalCourses: number;
  courses: { title: string; percent: number; completed: boolean }[];
} | null;

type Props = {
  path: ProfilePath;
  rewards: RewardSummary | null;
  achievements: AchievementView[];
  projects: { title: string; passedAt: string | null }[];
  certificates: CertificateView[];
};

/**
 * The learner's own record on the profile page: path and course progress, XP, level, streak,
 * earned badges, passed projects and certificates. Progress shows completed platform
 * activities; it is not a verified measure of professional skill.
 */
export function LearningRecord({ path, rewards, achievements, projects, certificates }: Props) {
  const earned = achievements.filter((a) => a.earnedAt).sort((a, b) => b.earnedAt!.localeCompare(a.earnedAt!));
  return (
    <section className="card grid gap-6" aria-labelledby="record-heading">
      <div>
        <h2 id="record-heading" className="text-xl">Your learning record</h2>
        <p className="text-sm text-muted">Completed activities on The Code Corner. XP and levels are motivational, not qualifications.</p>
      </div>

      {path ? (
        <div className="grid gap-3">
          <ProgressBar value={path.percent} label={`${path.title} path`} detail={`${path.percent}% · ${path.completedCourses} of ${path.totalCourses} courses`} />
          <ul className="m-0 grid list-none gap-2 p-0 text-sm">
            {path.courses.map((c) => (
              <li key={c.title} className="flex justify-between gap-3">
                <span>{c.title}</span>
                <span className="font-code text-xs text-subtle">{c.completed ? "Completed" : `${c.percent}%`}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-muted">You’re not enrolled in a learning path.</p>
      )}

      {rewards && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div><p className="text-xs text-muted">Total XP</p><p className="font-display text-xl font-semibold">{formatXp(rewards.totalXp)}</p></div>
          <div><p className="text-xs text-muted">Level</p><p className="font-display text-xl font-semibold">{rewards.level.level} · {rewards.level.title}</p></div>
          <div><p className="text-xs text-muted">Streak</p><p className="font-display text-xl font-semibold">{rewards.currentStreak} {rewards.currentStreak === 1 ? "day" : "days"}</p><p className="text-xs text-muted">Longest: {rewards.longestStreak}</p></div>
          <LevelProgress level={rewards.level} className="sm:col-span-3" />
        </div>
      )}

      <div>
        <h3 className="mb-3 text-lg">Badges ({earned.length} of {achievements.length})</h3>
        {earned.length ? (
          <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
            {earned.slice(0, 4).map((a) => <li key={a.id}><AchievementBadge achievement={a} headingLevel={3} /></li>)}
          </ul>
        ) : (
          <p className="text-sm text-muted">No badges yet. Complete your first lesson to earn First Steps.</p>
        )}
        <Link className="link mt-3 inline-block text-sm" href={routes.achievements}>All achievements</Link>
      </div>

      <div>
        <h3 className="mb-2 text-lg">Completed projects</h3>
        {projects.length ? (
          <ul className="m-0 grid list-none gap-1 p-0 text-sm">
            {projects.map((p) => (
              <li key={p.title} className="flex justify-between gap-3"><span>✓ {p.title}</span><span className="font-code text-xs text-subtle">{formatDate(p.passedAt)}</span></li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No projects passed yet.</p>
        )}
      </div>

      <div>
        <h3 className="mb-2 text-lg">Certificates</h3>
        {certificates.filter((c) => c.status === "active").length ? (
          <ul className="m-0 grid list-none gap-1 p-0 text-sm">
            {certificates.filter((c) => c.status === "active").map((c) => (
              <li key={c.id}>{c.title} · <span className="font-code text-xs">{c.number}</span> · issued {formatDate(c.issuedAt)}</li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No certificates yet.</p>
        )}
        <Link className="link mt-2 inline-block text-sm" href={routes.certificates}>Certificates</Link>
      </div>
    </section>
  );
}
