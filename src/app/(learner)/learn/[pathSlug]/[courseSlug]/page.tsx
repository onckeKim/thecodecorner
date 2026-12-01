import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Breadcrumbs } from "@/components/curriculum/breadcrumbs";
import { CourseStatusBadge } from "@/components/curriculum/course-status-badge";
import { EnrolPrompt } from "@/components/curriculum/enrol-prompt";
import { LessonList } from "@/components/curriculum/lesson-list";
import { Callout } from "@/components/ui/callout";
import { LevelBadge } from "@/components/ui/level-badge";
import { ProgressBar } from "@/components/ui/progress-bar";
import { routes } from "@/lib/routes";
import { pluralise } from "@/lib/utils";
import { firstLessonOf } from "@/lib/curriculum/navigation";
import { getAssessmentLabels } from "@/server/assessment/service";
import { getProjectLabels } from "@/server/projects/service";
import { getChallengeLabels } from "@/server/sql/service";
import { findCourse } from "@/server/curriculum/service";
import { loadLearnerPath } from "@/server/progress/learner-context";

type Props = { params: Promise<{ pathSlug: string; courseSlug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { pathSlug, courseSlug } = await params;
  const { path } = await loadLearnerPath(pathSlug);
  return { title: findCourse(path, courseSlug)?.title ?? "Course" };
}

/** Course summary: status, progress, prerequisites, modules/lessons and the next lesson. */
export default async function CoursePage({ params }: Props) {
  const { pathSlug, courseSlug } = await params;
  const { viewer, path, progress, canStudy } = await loadLearnerPath(pathSlug);
  const course = findCourse(path, courseSlug);
  if (!course) notFound();
  const lessonIdsBy = (type: string) => course.modules.flatMap((m) => m.lessons.filter((l) => l.completionType === type).map((l) => l.id));
  const notes = canStudy
    ? Object.assign({}, ...(await Promise.all([getAssessmentLabels(viewer.id, lessonIdsBy("assessment")), getChallengeLabels(viewer.id, lessonIdsBy("challenge")), getProjectLabels(viewer, lessonIdsBy("project"))])))
    : {};

  const state = progress.courses[course.id];
  const index = path.courses.findIndex((c) => c.id === course.id) + 1;
  const prerequisites = path.courses.filter((c) => course.prerequisiteCourseIds.includes(c.id));
  const next = state?.nextLesson ?? null;
  const fallback = progress.current; // where to send learners who opened a locked course
  const review = firstLessonOf(path, course);

  return (
    <div className="site-container py-12" data-topic={course.theme ?? undefined}>
      <Breadcrumbs items={[{ label: "Dashboard", href: routes.dashboard }, { label: path.title, href: routes.learnPath(path.slug) }, { label: course.title }]} />

      <header className="mb-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-end [&>*]:min-w-0">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="tag tag--topic">Course {index} of {path.courses.length}</span>
            {canStudy && state && <CourseStatusBadge state={state.state} />}
            <LevelBadge level={course.level} />
          </div>
          <h1 className="mt-3 text-[clamp(1.9rem,1.3rem+2.2vw,2.7rem)]">{course.title}</h1>
          {course.summary && <p className="mt-3 max-w-[60ch] text-muted">{course.summary}</p>}
          {course.description && <p className="mt-2 max-w-[65ch] text-sm text-muted">{course.description}</p>}
          {prerequisites.length > 0 && (
            <p className="mt-3 text-sm text-muted">
              Requires:{" "}
              {prerequisites.map((p, i) => {
                const met = progress.courses[p.id]?.state === "completed" || !progress.courses[p.id]?.hasContent;
                return (
                  <span key={p.id}>
                    {i > 0 && ", "}
                    <b className="text-ink">{p.title}</b> {met ? "(completed ✓)" : "(not completed yet)"}
                  </span>
                );
              })}
            </p>
          )}
        </div>
        {canStudy && state && !state.locked && (
          <div className="card grid gap-4">
            {state.hasContent ? (
              <ProgressBar value={state.percent} theme={course.theme} label="Course progress" detail={`${state.completedLessons}/${state.totalLessons} lessons · ${state.percent}%`} />
            ) : (
              <p className="text-sm text-muted">Lessons for this course are coming soon.</p>
            )}
            {state.state === "completed" ? (
              <>
                <p className="text-sm font-medium text-success">✓ Course complete. You can revisit any lesson below.</p>
                {review && <Link className="btn btn--ghost whitespace-normal text-center leading-snug" href={review.href}>Review course</Link>}
              </>
            ) : next ? (
              <Link className="btn btn--primary whitespace-normal text-center leading-snug" href={routes.lesson(path.slug, next.courseSlug, next.moduleSlug, next.lessonSlug)}>
                {state.state === "in_progress" ? "Continue" : "Begin course"}: {next.title}
              </Link>
            ) : null}
          </div>
        )}
      </header>

      {!canStudy && <div className="mb-8"><EnrolPrompt pathSlug={path.slug} pathTitle={path.title} /></div>}
      {canStudy && state?.locked && (
        <div className="mb-8">
          <Callout variant="hint" title="This course is locked." role="status">
            Complete {state.blockedBy.join(" and ")} to unlock it. You can see what it covers below, but its lessons open once it’s unlocked.
          </Callout>
          <div className="mt-4 flex flex-wrap gap-3">
            {fallback && (
              <Link className="btn btn--primary" href={routes.lesson(path.slug, fallback.courseSlug, fallback.moduleSlug, fallback.lessonSlug)}>
                Go to your next lesson
              </Link>
            )}
            <Link className="btn btn--ghost" href={routes.learnPath(path.slug)}>Back to the roadmap</Link>
          </div>
        </div>
      )}

      <h2 className="mb-4 text-xl">What’s in this course</h2>
      {course.modules.length ? (
        <div className="grid gap-5">
          {course.modules.map((mod, i) => {
            const ms = progress.modules[mod.id];
            return (
              <section key={mod.id} className="card grid gap-3" aria-labelledby={`module-${mod.id}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <div>
                    <span className="font-code text-xs text-subtle">Module {i + 1}</span>
                    <h3 id={`module-${mod.id}`} className="text-lg">
                      {ms?.locked ? mod.title : <Link className="hover:text-accent" href={routes.learnModule(path.slug, course.slug, mod.slug)}>{mod.title}</Link>}
                    </h3>
                    {mod.summary && <p className="text-sm text-muted">{mod.summary}</p>}
                  </div>
                  <span className="font-code text-xs text-subtle">
                    {canStudy && ms ? `${ms.completedLessons} / ${ms.totalLessons} done` : pluralise(mod.lessons.length, "lesson")}
                  </span>
                </div>
                <LessonList pathSlug={path.slug} courseSlug={course.slug} module={mod} progress={canStudy ? progress : null} notes={notes} />
              </section>
            );
          })}
        </div>
      ) : (
        <Callout variant="hint">No modules have been published in this course yet.</Callout>
      )}
    </div>
  );
}
