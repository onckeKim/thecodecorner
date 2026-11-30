import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AttemptHistory } from "@/components/assessment/attempt-history";
import { AttemptReview } from "@/components/assessment/attempt-review";
import { StartAssessmentForm } from "@/components/assessment/start-assessment-form";
import { Breadcrumbs } from "@/components/curriculum/breadcrumbs";
import { Callout } from "@/components/ui/callout";
import { ProgressBar } from "@/components/ui/progress-bar";
import { formatPercent } from "@/lib/assessment/state";
import { routes } from "@/lib/routes";
import { formatDate, pluralise } from "@/lib/utils";
import { loadAttemptContext, type AttemptRouteParams } from "@/server/assessment/context";
import { getLessonAssessments } from "@/server/assessment/service";

type Props = { params: Promise<AttemptRouteParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { view } = await loadAttemptContext(await params);
  return { title: `Result: ${view.assessment.title}` };
}

/** Server-calculated result of a submitted attempt, with feedback allowed by the assessment. */
export default async function AttemptResultPage({ params }: Props) {
  const p = await params;
  const { viewer, path, progress, loc, view, lessonHref, lessonRef } = await loadAttemptContext(p);
  const { attempt, assessment } = view;
  if (attempt.status !== "submitted") {
    redirect(routes.assessmentAttempt(lessonRef.pathSlug, lessonRef.courseSlug, lessonRef.moduleSlug, lessonRef.lessonSlug, attempt.id));
  }

  const summary = (await getLessonAssessments(viewer.id, loc.lesson.id)).find((a) => a.id === assessment.id);
  const state = summary?.state;
  const passed = !!attempt.passed;
  const lessonCompleted = progress.lessons[loc.lesson.id]?.status === "completed";
  const completesLesson = loc.lesson.completionType === "assessment";
  const courseState = progress.courses[loc.course.id];
  const nextLocked = loc.next ? (progress.lessons[loc.next.lessonId]?.locked ?? false) : true;
  const resultHref = (id: string) => routes.assessmentResult(lessonRef.pathSlug, lessonRef.courseSlug, lessonRef.moduleSlug, lessonRef.lessonSlug, id);
  const anyFeedback = assessment.show_answers_after_submission || assessment.show_explanations;

  return (
    <div className="site-container max-w-3xl py-10" data-topic={loc.course.theme ?? undefined}>
      <Breadcrumbs
        items={[
          { label: path.title, href: routes.learnPath(path.slug) },
          { label: loc.course.title, href: routes.learnCourse(path.slug, loc.course.slug) },
          { label: loc.lesson.title, href: lessonHref },
          { label: `Attempt ${attempt.attempt_number} result` },
        ]}
      />
      <p className="m-0 font-code text-xs text-subtle">
        Attempt {attempt.attempt_number} · submitted {formatDate(attempt.submitted_at)}
        {attempt.submission_reason === "time_limit" && " · submitted automatically when time ran out"}
      </p>
      <h1 className="mt-2 mb-6 text-[clamp(1.7rem,1.2rem+2vw,2.4rem)]">{assessment.title}</h1>

      <section className="card grid gap-4" aria-labelledby="result-heading">
        <h2 id="result-heading" className="sr-only">Your result</h2>
        <div role="status" className={passed ? "callout callout--success" : "callout callout--error"}>
          <strong>{passed ? "Passed." : "Not passed."}</strong>{" "}
          You scored <b>{formatPercent(attempt.percent)}</b> ({attempt.points_earned} of {pluralise(attempt.points_available ?? 0, "point")}).
          The pass mark is {assessment.pass_mark_percent}%.
        </div>
        <ProgressBar value={attempt.percent ?? 0} label="Score" detail={`${formatPercent(attempt.percent)} · pass mark ${assessment.pass_mark_percent}%`} ariaLabel={`Score ${formatPercent(attempt.percent)}`} />
        <ul className="m-0 grid gap-1 p-0 text-sm list-none">
          {completesLesson && (
            <li>
              Lesson status:{" "}
              {lessonCompleted ? <b className="text-success">✓ {loc.lesson.title} is complete</b> : <b>not complete yet: pass this {assessment.required_for_completion ? "required " : ""}assessment to complete it</b>}
            </li>
          )}
          {!assessment.required_for_completion && <li>This is optional practice: it doesn’t affect your progress.</li>}
          {state && state.bestPercent != null && <li>Best score so far: <b>{formatPercent(state.bestPercent)}</b>{state.passed && !passed && " (already passed: this result doesn’t change that)"}</li>}
          {state && state.attemptsRemaining != null && <li>{pluralise(state.attemptsRemaining, "attempt")} remaining</li>}
          {completesLesson && courseState?.hasContent && <li>Course progress: {courseState.completedLessons}/{courseState.totalLessons} lessons · {courseState.percent}%</li>}
        </ul>

        <div className="flex flex-wrap gap-3">
          {passed || state?.passed ? (
            <>
              {loc.next && !nextLocked ? (
                <Link className="btn btn--primary" href={loc.next.href}>Continue to {loc.next.title} →</Link>
              ) : (
                <Link className="btn btn--primary" href={lessonHref}>Continue</Link>
              )}
              <Link className="btn btn--ghost" href={routes.learnCourse(path.slug, loc.course.slug)}>Course overview</Link>
            </>
          ) : state?.canStart ? (
            <>
              <StartAssessmentForm assessmentId={assessment.id} {...lessonRef} label={state.activeAttempt ? `Resume attempt ${state.activeAttempt.attemptNumber}` : "Try again"} />
              <Link className="btn btn--ghost self-start" href={routes.learnCourse(path.slug, loc.course.slug)}>Review the course material</Link>
            </>
          ) : (
            <>
              <Callout variant="hint" title="No attempts left.">You’ve used every attempt for this assessment. Review the course material and contact support if you need another attempt.</Callout>
              <Link className="btn btn--ghost" href={routes.learnCourse(path.slug, loc.course.slug)}>Review the course material</Link>
            </>
          )}
          <Link className="btn btn--ghost self-start" href={lessonHref}>Back to lesson</Link>
        </div>
      </section>

      <section className="mt-10 grid gap-4" aria-labelledby="review-heading">
        <h2 id="review-heading" className="m-0 text-xl">Question review</h2>
        {!anyFeedback && (
          <p className="m-0 text-sm text-muted">This assessment shows which questions you got right, but not the correct answers or explanations.</p>
        )}
        <AttemptReview questions={view.questions} showAnswers={assessment.show_answers_after_submission} />
      </section>

      {state && state.history.length > 1 && (
        <section className="mt-10">
          <AttemptHistory attempts={state.history} reviewHref={resultHref} />
        </section>
      )}
    </div>
  );
}
