import Link from "next/link";

import { routes } from "@/lib/routes";
import type { PathOutline, PathProgress } from "@/types/domain";

/** What comes after the current lesson: the next lesson and the next course (with its unlock rule). */
export function UpNext({ path, progress }: { path: PathOutline; progress: PathProgress }) {
  if (progress.isComplete) return null;
  const after = progress.afterCurrent;
  const afterLocked = after ? (progress.lessons[after.lessonId]?.locked ?? true) : false;
  const nextCourse = path.courses.find((c) => c.id === progress.nextCourseId);
  const nextState = nextCourse ? progress.courses[nextCourse.id] : undefined;
  if (!after && !nextCourse) return null;

  return (
    <section aria-labelledby="upnext-heading" className="card grid content-start gap-3">
      <h2 id="upnext-heading" className="text-lg">Coming up</h2>
      <ul className="m-0 grid list-none gap-3 p-0 text-sm">
        {after && (
          <li>
            <span className="eyebrow block">After this lesson</span>
            {afterLocked ? (
              <span className="font-medium">{after.title}</span>
            ) : (
              <Link className="font-medium hover:text-accent" href={routes.lesson(path.slug, after.courseSlug, after.moduleSlug, after.lessonSlug)}>{after.title}</Link>
            )}
            <span className="block text-muted">{after.courseTitle} · {after.moduleTitle}</span>
          </li>
        )}
        {nextCourse && nextState && (
          <li>
            <span className="eyebrow block">Next course</span>
            <span className="font-medium">{nextCourse.title}</span>
            <span className="block text-muted">
              {nextState.state === "locked" ? `Complete ${nextState.blockedBy.join(" and ")} to unlock this course.` : "Available now."}
            </span>
          </li>
        )}
      </ul>
    </section>
  );
}
