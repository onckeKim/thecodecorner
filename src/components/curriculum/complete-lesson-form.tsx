"use client";

import Link from "next/link";
import { useActionState } from "react";

import { Callout } from "@/components/ui/callout";
import { SubmitButton } from "@/components/ui/submit-button";
import { completeLessonAction, type CompleteLessonState } from "@/server/progress/actions";
import type { LessonLink } from "@/types/domain";

const initial: CompleteLessonState = { status: "idle" };

/** What to show once the course containing this lesson is complete (computed on the server). */
export type CourseHandoff = {
  courseTitle: string;
  reviewHref: string | null;
  roadmapHref: string;
  dashboardHref: string;
  pathTitle: string;
  /** Every required lesson in the path is complete. */
  pathComplete: boolean;
  nextCourse:
    | { title: string; href: string | null; locked: boolean; blockedBy: string[]; hasContent: boolean }
    | null;
};

type Props = {
  lessonId: string;
  pathSlug: string;
  alreadyCompleted: boolean;
  /** False for lessons that can't be marked complete here (no content, or completed by an activity). */
  canComplete: boolean;
  blockedReason?: string;
  /** Next lesson in curriculum order, only when the learner can open it. */
  next: LessonLink | null;
  courseHref: string;
  /** Non-null once the course is complete. */
  handoff: CourseHandoff | null;
  /** Show the hand-off without a fresh completion (e.g. revisiting the course's last lesson). */
  showHandoff: boolean;
};

export function CompleteLessonForm({ lessonId, pathSlug, alreadyCompleted, canComplete, blockedReason, next, courseHref, handoff, showHandoff }: Props) {
  const [state, action] = useActionState(completeLessonAction, initial);
  const done = alreadyCompleted || state.status === "success";
  const justFinishedCourse = state.status === "success" && state.result.courseCompleted && !state.result.alreadyCompleted;
  const handoffVisible = !!handoff && (justFinishedCourse || showHandoff);

  return (
    <div className="grid gap-4">
      {state.status === "success" && !handoffVisible && (
        <Callout variant="success" title={state.result.alreadyCompleted ? "Already completed." : "Lesson complete."} role="status">
          {state.result.moduleCompleted && !state.result.alreadyCompleted ? "You’ve finished this module. " : ""}
          Course progress: {state.result.coursePercent}%.
        </Callout>
      )}
      {state.status === "error" && <Callout variant="error" role="alert">{state.message}</Callout>}

      {handoffVisible && handoff ? (
        <Handoff handoff={handoff} fresh={justFinishedCourse} />
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {done ? (
            <span className="tag" style={{ color: "var(--success)", background: "var(--success-soft)", borderColor: "transparent" }}>
              ✓ Completed
            </span>
          ) : canComplete ? (
            <form action={action}>
              <input type="hidden" name="lessonId" value={lessonId} />
              <input type="hidden" name="pathSlug" value={pathSlug} />
              <SubmitButton pendingLabel="Saving…">Mark as complete</SubmitButton>
            </form>
          ) : (
            <p className="m-0 text-sm text-muted">{blockedReason}</p>
          )}
          {done &&
            (next ? (
              <Link className="btn btn--primary" href={next.href}>Next lesson →</Link>
            ) : (
              <Link className="btn btn--ghost" href={courseHref}>Back to course</Link>
            ))}
        </div>
      )}
    </div>
  );
}

function Handoff({ handoff, fresh }: { handoff: CourseHandoff; fresh: boolean }) {
  if (handoff.pathComplete && (!handoff.nextCourse || !handoff.nextCourse.hasContent)) {
    return (
      <section className="card grid gap-4" aria-labelledby="handoff-title" role="status">
        <h2 id="handoff-title" className="m-0 text-xl">{fresh ? "🎉 " : ""}You’ve completed the {handoff.pathTitle} path</h2>
        <p className="m-0 text-muted">Every required lesson in this path is complete. You can revisit any lesson at any time.</p>
        <div className="flex flex-wrap gap-3">
          <Link className="btn btn--primary" href={handoff.roadmapHref}>View your roadmap</Link>
          <Link className="btn btn--ghost" href={handoff.dashboardHref}>Go to your dashboard</Link>
          {handoff.reviewHref && <Link className="btn btn--ghost" href={handoff.reviewHref}>Review this course</Link>}
        </div>
      </section>
    );
  }
  const nc = handoff.nextCourse;
  return (
    <section className="card grid gap-4" aria-labelledby="handoff-title" role="status">
      <h2 id="handoff-title" className="m-0 text-xl">{fresh ? "🎉 " : ""}{handoff.courseTitle} complete</h2>
      {nc ? (
        nc.href && !nc.locked ? (
          <p className="m-0 text-muted">Next up: <b className="text-ink">{nc.title}</b> is now unlocked.</p>
        ) : !nc.hasContent ? (
          <p className="m-0 text-muted">Next up: <b className="text-ink">{nc.title}</b>. Its lessons are coming soon.</p>
        ) : (
          <p className="m-0 text-muted">
            Next up: <b className="text-ink">{nc.title}</b>
            {nc.blockedBy.length ? <>, which unlocks after {nc.blockedBy.join(" and ")}.</> : "."}
          </p>
        )
      ) : (
        <p className="m-0 text-muted">This was the last course in the path.</p>
      )}
      <div className="flex flex-wrap gap-3">
        {nc?.href && !nc.locked && <Link className="btn btn--primary" href={nc.href}>Continue to {nc.title} →</Link>}
        <Link className={nc?.href && !nc.locked ? "btn btn--ghost" : "btn btn--primary"} href={handoff.roadmapHref}>Return to roadmap</Link>
        {handoff.reviewHref && <Link className="btn btn--ghost" href={handoff.reviewHref}>Review this course</Link>}
      </div>
    </section>
  );
}
