import { formatDate } from "@/lib/utils";
import type { AchievementView } from "@/server/achievements/service";

/**
 * A badge: the achievement's icon, name and description, and when (and from what) the learner
 * earned it. Locked badges show the requirement only.
 */
export function AchievementBadge({ achievement: a, headingLevel = 3 }: { achievement: AchievementView; headingLevel?: 2 | 3 }) {
  const H = `h${headingLevel}` as "h2" | "h3";
  const earned = !!a.earnedAt;
  return (
    <article
      className={`card flex h-full gap-4 ${earned ? "" : "opacity-70"}`}
      aria-label={`${a.title}: ${earned ? "earned" : "not earned yet"}`}
      data-badge={a.badgeReference ?? a.slug}
    >
      <span
        className="icon-box flex-none text-xl"
        aria-hidden="true"
        style={{ background: earned ? "var(--success-soft)" : "var(--bg-alt)", filter: earned ? undefined : "grayscale(1)" }}
      >
        {earned ? a.icon ?? "★" : "🔒"}
      </span>
      <div className="min-w-0">
        <H className="text-lg">{a.title}</H>
        {a.description && <p className="text-sm text-muted">{a.description}</p>}
        <p className="mt-2 font-code text-xs text-subtle">
          {earned ? <>Earned {formatDate(a.earnedAt!)}</> : "Not earned yet"}
        </p>
        {earned && a.context && <p className="mt-1 text-xs text-muted">{a.context}</p>}
      </div>
    </article>
  );
}
