import Link from "next/link";

import { ProgressBar } from "@/components/ui/progress-bar";
import { routes } from "@/lib/routes";
import { formatDate, pluralise } from "@/lib/utils";
import type { Enrolment, PathOutline, PathProgress } from "@/types/domain";

/** The learner's active path: name, description, enrolment date and overall progress. */
export function PathSummary({ path, progress, enrolment }: { path: PathOutline; progress: PathProgress; enrolment: Enrolment }) {
  const currentCourse = path.courses.find((c) => c.id === progress.currentCourseId);
  return (
    <section aria-labelledby="path-heading" className="card grid content-start gap-4">
      <span className="eyebrow">Your learning path</span>
      <div>
        <h2 id="path-heading" className="text-xl">{path.title}</h2>
        {path.summary && <p className="mt-1 text-sm text-muted">{path.summary}</p>}
      </div>
      <ProgressBar value={progress.percent} label="Path progress" detail={`${progress.percent}%`} />
      <dl className="m-0 grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="font-code text-[0.7rem] text-subtle uppercase">Courses</dt>
          <dd className="m-0 font-medium">{progress.completedCourses} of {progress.totalCourses} completed</dd>
        </div>
        <div>
          <dt className="font-code text-[0.7rem] text-subtle uppercase">Lessons</dt>
          <dd className="m-0 font-medium">{progress.completedLessons} of {pluralise(progress.totalLessons, "lesson")}</dd>
        </div>
        <div>
          <dt className="font-code text-[0.7rem] text-subtle uppercase">Current course</dt>
          <dd className="m-0 font-medium">{progress.isComplete ? "All complete" : (currentCourse?.title ?? "–")}</dd>
        </div>
        <div>
          <dt className="font-code text-[0.7rem] text-subtle uppercase">Enrolled</dt>
          <dd className="m-0 font-medium">{formatDate(enrolment.enrolledAt)}</dd>
        </div>
      </dl>
      <div>
        <Link className="link text-sm" href={routes.learnPath(path.slug)}>View the full roadmap</Link>
      </div>
    </section>
  );
}
