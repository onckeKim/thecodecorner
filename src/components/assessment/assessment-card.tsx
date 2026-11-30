import { ASSESSMENT_TYPE_LABELS, STATE_LABELS, formatDuration, formatPercent } from "@/lib/assessment/state";
import { routes } from "@/lib/routes";
import { pluralise } from "@/lib/utils";
import type { AssessmentSummary } from "@/server/assessment/service";

import { AttemptHistory } from "./attempt-history";
import { StartAssessmentForm } from "./start-assessment-form";

type LessonRef = { pathSlug: string; courseSlug: string; moduleSlug: string; lessonSlug: string };

/** Assessment overview on a lesson page: rules, the learner's state, the next action and history. */
export function AssessmentCard({ assessment: a, lesson, completesLesson }: { assessment: AssessmentSummary; lesson: LessonRef; completesLesson: boolean }) {
  const s = a.state;
  const { pathSlug, courseSlug, moduleSlug, lessonSlug } = lesson;
  const attemptsText =
    a.maxAttempts == null ? "Unlimited attempts" : `${s.attemptsUsed} of ${pluralise(a.maxAttempts, "attempt")} used`;
  const facts = [
    pluralise(a.questionCount, "question"),
    `${pluralise(a.totalPoints, "point")}`,
    `Pass mark ${a.passMark}%`,
    attemptsText,
    formatDuration(a.timeLimitSeconds) ? `Time limit ${formatDuration(a.timeLimitSeconds)}` : "Untimed",
  ];
  const actionLabel =
    s.kind === "in_progress" ? `Resume attempt ${s.activeAttempt?.attemptNumber}`
    : s.kind === "not_started" ? `Start ${ASSESSMENT_TYPE_LABELS[a.type].toLowerCase()}`
    : s.kind === "passed" ? "Retake for practice"
    : "Try again";

  return (
    <section className="question grid gap-4" aria-labelledby={`assessment-${a.id}`}>
      <div className="question__head">
        <span className="tag tag--topic">{ASSESSMENT_TYPE_LABELS[a.type]}</span>
        <span className="tag">{a.required ? (completesLesson ? "Required to complete this lesson" : "Required") : "Optional practice"}</span>
        <span className="question__num">{STATE_LABELS[s.kind]}</span>
      </div>
      <div>
        <h2 id={`assessment-${a.id}`} className="m-0 text-xl">{a.title}</h2>
        {a.description && <p className="mt-2 mb-0 text-muted">{a.description}</p>}
      </div>
      <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 font-code text-xs text-subtle">
        {facts.map((f) => <li key={f}>{f}</li>)}
      </ul>

      {s.history.length > 0 && (
        <p className="m-0 text-sm">
          {s.passed ? <b className="text-success">✓ Passed.</b> : <b>Not passed yet.</b>} Best score: <b>{formatPercent(s.bestPercent)}</b>
          {s.attemptsRemaining != null && !s.passed && <> · {pluralise(s.attemptsRemaining, "attempt")} left</>}
        </p>
      )}
      {s.kind === "attempts_exhausted" && (
        <div className="callout callout--error" role="status">
          <strong>No attempts left.</strong> You’ve used all {a.maxAttempts} attempts for this assessment. Review the lesson material and contact support if you need another attempt.
        </div>
      )}
      {a.questionCount === 0 ? (
        <p className="m-0 text-sm text-muted">This assessment isn’t available yet.</p>
      ) : s.canStart ? (
        <StartAssessmentForm assessmentId={a.id} {...lesson} label={actionLabel} variant={s.kind === "passed" ? "ghost" : "primary"} />
      ) : null}
      {s.kind === "in_progress" && s.activeAttempt?.expiresAt && (
        <p className="m-0 text-xs text-subtle">The timer for this attempt keeps running while you’re away.</p>
      )}

      <AttemptHistory attempts={s.history} reviewHref={(id) => routes.assessmentResult(pathSlug, courseSlug, moduleSlug, lessonSlug, id)} />
    </section>
  );
}
