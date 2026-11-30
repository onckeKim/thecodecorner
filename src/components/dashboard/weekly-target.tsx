import { ProgressBar } from "@/components/ui/progress-bar";
import { pluralise } from "@/lib/utils";
import type { WeeklySummary } from "@/server/progress/insights";

/**
 * Weekly target. We don't track study time, so progress is measured in active learning
 * days this week (Monday–Sunday in the learner's time zone), never in hours.
 */
export function WeeklyTarget({ weekly, label }: { weekly: WeeklySummary; label: string | null }) {
  return (
    <section aria-labelledby="weekly-heading" className="card grid content-start gap-3">
      <span className="eyebrow">This week</span>
      <h2 id="weekly-heading" className="text-lg">Weekly learning target</h2>
      {label ? (
        <>
          <p className="text-sm text-muted">
            Your target: <b className="text-ink">{label}</b> a week
            {weekly.targetDays ? <> (about {pluralise(weekly.targetDays, "active day")})</> : null}.
          </p>
          {weekly.targetDays && (
            <ProgressBar
              value={weekly.percent}
              label="Active days this week"
              detail={`${weekly.activeDays} of ${weekly.targetDays}`}
            />
          )}
          <p className="text-sm">
            {weekly.met ? (
              <b className="text-success">✓ You’ve reached your target this week.</b>
            ) : (
              <>
                {pluralise(weekly.activeDays, "active day")} and {pluralise(weekly.lessonsCompleted, "lesson")} completed so far this week.
              </>
            )}
          </p>
        </>
      ) : (
        <p className="text-sm text-muted">You haven’t set a weekly target yet. You can add one in your profile.</p>
      )}
    </section>
  );
}
