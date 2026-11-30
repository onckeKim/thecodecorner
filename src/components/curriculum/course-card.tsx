import Link from "next/link";

import { LevelBadge } from "@/components/ui/level-badge";
import { ProgressBar } from "@/components/ui/progress-bar";
import { routes } from "@/lib/routes";
import { pluralise } from "@/lib/utils";
import type { CourseOutline, CourseState } from "@/types/domain";

import { CourseStatusBadge } from "./course-status-badge";

/** Course card on the roadmap: status, course progress, and why it's locked. Locked cards aren't links. */
export function CourseCard({ pathSlug, course, index, state }: { pathSlug: string; course: CourseOutline; index: number; state?: CourseState }) {
  const lessonCount = course.modules.reduce((n, m) => n + m.lessons.filter((l) => l.isRequired).length, 0);
  const locked = state?.locked ?? false;
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="icon-box" aria-hidden="true">{course.icon ?? index}</span>
        {state ? <CourseStatusBadge state={state.state} /> : <span className="font-code text-xs text-subtle">Course {index}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <h3>
          <span className="sr-only">Course {index}: </span>
          {course.title}
        </h3>
        <LevelBadge level={course.level} />
      </div>
      {course.summary && <p className="text-muted">{course.summary}</p>}
      {state && !locked && state.hasContent && (
        <ProgressBar value={state.percent} theme={course.theme} label="Course progress" detail={`${state.percent}% · ${state.completedLessons}/${state.totalLessons} lessons`} />
      )}
      {state && !locked && !state.hasContent && <p className="text-sm text-muted">Lessons coming soon.</p>}
      {locked && <p className="text-sm text-muted" role="note">Complete {state?.blockedBy.join(" and ")} to unlock this course.</p>}
      <div className="topic-card__meta">
        <span>{pluralise(course.modules.length, "module")} · {pluralise(lessonCount, "lesson")}</span>
        {course.estimatedHours && <span>~{course.estimatedHours} h</span>}
      </div>
    </>
  );

  return locked ? (
    <div className="card topic-card min-w-0" data-topic={course.theme ?? undefined} aria-disabled="true">{body}</div>
  ) : (
    <Link href={routes.learnCourse(pathSlug, course.slug)} className="card card--hover topic-card min-w-0" data-topic={course.theme ?? undefined}>
      {body}
    </Link>
  );
}
