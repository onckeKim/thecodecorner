import Link from "next/link";

import { CourseStatusBadge } from "@/components/curriculum/course-status-badge";
import { ProgressBar } from "@/components/ui/progress-bar";
import { routes } from "@/lib/routes";
import type { PathOutline, PathProgress } from "@/types/domain";

/**
 * Compact roadmap with course progress. Labels say "course progress", not skill level:
 * finishing a course isn't a verified skill assessment.
 */
export function RoadmapSummary({ path, progress }: { path: PathOutline; progress: PathProgress }) {
  return (
    <section aria-labelledby="roadmap-heading" className="card grid content-start gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="roadmap-heading" className="text-xl">Your {path.title} roadmap</h2>
        <Link className="link text-sm" href={routes.learnPath(path.slug)}>Open roadmap</Link>
      </div>
      <ol className="m-0 grid list-none gap-3 p-0">
        {path.courses.map((course, i) => {
          const s = progress.courses[course.id];
          if (!s) return null;
          const isCurrent = course.id === progress.currentCourseId && !progress.isComplete;
          return (
            <li
              key={course.id}
              data-topic={course.theme ?? undefined}
              className={`grid gap-2 rounded-[var(--radius-sm)] border p-4 ${isCurrent ? "border-accent bg-accent-soft" : "border-line"}`}
              aria-current={isCurrent ? "step" : undefined}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-3">
                  <span className="option__key flex-none" aria-hidden="true">{i + 1}</span>
                  {s.state === "locked" ? (
                    <span className="font-medium text-muted">{course.title}</span>
                  ) : (
                    <Link className="font-medium hover:text-accent" href={routes.learnCourse(path.slug, course.slug)}>{course.title}</Link>
                  )}
                  {isCurrent && <span className="sr-only">(current course)</span>}
                </span>
                <CourseStatusBadge state={s.state} />
              </div>
              {s.state === "locked" ? (
                <p className="text-sm text-muted">Complete {s.blockedBy.join(" and ")} to unlock this course.</p>
              ) : !s.hasContent ? (
                <p className="text-sm text-muted">Lessons for this course are coming soon.</p>
              ) : (
                <ProgressBar
                  value={s.percent}
                  theme={course.theme}
                  label="Course progress"
                  ariaLabel={`${course.title} course progress`}
                  detail={`${s.percent}% complete · ${s.completedLessons}/${s.totalLessons} lessons`}
                />
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
