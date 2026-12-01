import { ProgressBar } from "@/components/ui/progress-bar";
import { pluralise } from "@/lib/utils";
import type { WeeklySummary } from "@/server/progress/insights";

/**
 * Weekly target. The learner's preference is a time commitment (e.g. "3–5 hours"), but we
 * don't track study time, so recorded progress is measured in active learning days this week
 * (Monday–Sunday): days with a completed lesson or a passed quiz, SQL challenge or project.
 * Preference and recorded activity are labelled separately; hours are never claimed.
 */
export function WeeklyTarget({ weekly, label }: { weekly: WeeklySummary; label: string | null }) {
  const a = weekly.activity;
  const recorded = a
    ? [
        pluralise(a.lessons, "lesson"),
        a.quizzes ? pluralise(a.quizzes, "quiz", "quizzes") : null,
        a.challenges ? pluralise(a.challenges, "SQL challenge") : null,
        a.projects ? pluralise(a.projects, "project") : null,
      ].filter(Boolean).join(", ")
    : pluralise(weekly.lessonsCompleted, "lesson");
  return (
    <section aria-labelledby="weekly-heading" className="card grid content-start gap-3">
      <span className="eyebrow">This week</span>
      <h2 id="weekly-heading" className="text-lg">Weekly learning target</h2>
      {label ? (
        <>
          <p className="text-sm text-muted">
            Your preference: <b className="text-ink">{label}</b> a week
            {weekly.targetDays ? <> (we aim for about {pluralise(weekly.targetDays, "active day")})</> : null}.
          </p>
          {weekly.targetDays && (
            <ProgressBar value={weekly.percent} label="Active days this week" detail={`${weekly.activeDays} of ${weekly.targetDays}`} />
          )}
          {weekly.met && <p className="text-sm"><b className="text-success">✓ You’ve reached your target this week.</b></p>}
        </>
      ) : (
        <p className="text-sm text-muted">You haven’t set a weekly target yet. You can add one in your profile.</p>
      )}
      <p className="text-sm">
        <span className="text-muted">Recorded this week: </span>
        {pluralise(weekly.activeDays, "active day")}; {recorded} completed.
      </p>
      <p className="text-xs text-subtle">We count completed activities, not hours.</p>
    </section>
  );
}
