import { ProgressBar } from "@/components/ui/progress-bar";
import type { LevelProgress as Level } from "@/lib/rewards/levels";

const nf = new Intl.NumberFormat("en-ZA");
export const formatXp = (n: number) => `${nf.format(n)} XP`;

/** Current level and progress to the next one (values come from levelProgress, never NaN). */
export function LevelProgress({ level, className }: { level: Level; className?: string }) {
  return (
    <div className={className}>
      <p className="mb-2 text-sm">
        <b className="text-ink">Level {level.level}</b> <span className="text-muted">· {level.title}</span>
      </p>
      {level.isMaxLevel ? (
        <p className="text-sm text-muted">You’ve reached the highest level. Your XP keeps counting.</p>
      ) : (
        <ProgressBar
          value={level.percent}
          label={`Next: Level ${level.next!.level} · ${level.next!.title}`}
          ariaLabel={`Progress to level ${level.next!.level}`}
          detail={`${formatXp(level.xpToNext)} to go`}
        />
      )}
    </div>
  );
}
