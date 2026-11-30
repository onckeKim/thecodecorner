import type { Metadata } from "next";
import Link from "next/link";

import { Breadcrumbs } from "@/components/curriculum/breadcrumbs";
import { CourseCard } from "@/components/curriculum/course-card";
import { EnrolPrompt } from "@/components/curriculum/enrol-prompt";
import { Callout } from "@/components/ui/callout";
import { ProgressBar } from "@/components/ui/progress-bar";
import { routes } from "@/lib/routes";
import { formatDate } from "@/lib/utils";
import { getEnforcePrerequisites } from "@/server/curriculum/service";
import { loadLearnerPath } from "@/server/progress/learner-context";

type Props = { params: Promise<{ pathSlug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { path } = await loadLearnerPath((await params).pathSlug);
  return { title: path.title };
}

/** Learner roadmap for a path: progress, courses in order, status and unlock rules. */
export default async function LearnPathPage({ params }: Props) {
  const { pathSlug } = await params;
  const { path, progress, canStudy, enrolment, viewer } = await loadLearnerPath(pathSlug);
  const enforce = await getEnforcePrerequisites();
  const current = progress.current;

  return (
    <div className="site-container py-12">
      <Breadcrumbs items={[{ label: "Dashboard", href: routes.dashboard }, { label: path.title }]} />
      <header className="mb-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-end [&>*]:min-w-0">
        <div>
          <span className="eyebrow">Learning path</span>
          <h1 className="mt-2 text-[clamp(2rem,1.4rem+2.4vw,2.9rem)]">{path.title}</h1>
          {path.summary && <p className="mt-3 max-w-[60ch] text-muted">{path.summary}</p>}
          {path.description && <p className="mt-2 max-w-[65ch] text-sm text-muted">{path.description}</p>}
          {enrolment && <p className="mt-3 font-code text-xs text-subtle">Enrolled {formatDate(enrolment.enrolledAt)}</p>}
        </div>
        {canStudy && (
          <div className="card grid gap-4">
            <ProgressBar value={progress.percent} label="Path progress" detail={`${progress.completedCourses} of ${progress.totalCourses} courses · ${progress.percent}%`} />
            {progress.isComplete ? (
              <p className="text-sm font-medium text-success">✓ You’ve completed every course in this path.</p>
            ) : current ? (
              <Link className="btn btn--primary whitespace-normal text-center leading-snug" href={routes.lesson(path.slug, current.courseSlug, current.moduleSlug, current.lessonSlug)}>
                {current.reason === "resume" ? "Resume" : current.reason === "start" ? "Start" : "Continue"}: {current.title}
              </Link>
            ) : (
              <p className="text-sm text-muted">Your next lesson isn’t available yet.</p>
            )}
          </div>
        )}
      </header>

      {!enrolment && !viewer.isAdmin && <div className="mb-8"><EnrolPrompt pathSlug={path.slug} pathTitle={path.title} /></div>}
      {viewer.isAdmin && (
        <div className="mb-8">
          <Callout variant="hint" title="Admin preview.">
            Locks don’t apply to administrators.{!enforce && " Prerequisites are currently switched off for everyone."}
          </Callout>
        </div>
      )}

      <h2 className="mb-4 text-xl">Courses</h2>
      {path.courses.length ? (
        <ol className="m-0 grid list-none gap-5 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {path.courses.map((course, i) => (
            <li key={course.id} className="grid min-w-0">
              <CourseCard pathSlug={path.slug} course={course} index={i + 1} state={canStudy ? progress.courses[course.id] : undefined} />
            </li>
          ))}
        </ol>
      ) : (
        <Callout variant="hint">No courses have been published in this path yet.</Callout>
      )}
    </div>
  );
}
