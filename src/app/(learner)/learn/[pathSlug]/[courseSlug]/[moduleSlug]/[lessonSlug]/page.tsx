import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Breadcrumbs } from "@/components/curriculum/breadcrumbs";
import { CompleteLessonForm, type CourseHandoff } from "@/components/curriculum/complete-lesson-form";
import { CourseContents } from "@/components/curriculum/course-contents";
import { EnrolPrompt } from "@/components/curriculum/enrol-prompt";
import { LessonContent } from "@/components/curriculum/lesson-content";
import { Callout } from "@/components/ui/callout";
import { ProgressBar } from "@/components/ui/progress-bar";
import { parseContent } from "@/lib/content/blocks";
import { LESSON_TYPE_LABELS } from "@/lib/curriculum/labels";
import { courseAfter, firstLessonOf, locateLesson } from "@/lib/curriculum/navigation";
import { routes } from "@/lib/routes";
import { formatMinutes } from "@/lib/utils";
import { AssessmentCard } from "@/components/assessment/assessment-card";
import { ProjectCard } from "@/components/projects/project-card";
import { ChallengeList } from "@/components/sql/challenge-list";
import { getAssessmentLabels, getLessonAssessments, getLessonExercises } from "@/server/assessment/service";
import { getChallengeLabels, getLessonChallenges, listDatasets } from "@/server/sql/service";
import { getLessonDetail, getLessonResources } from "@/server/curriculum/service";
import { getLessonProjects, getProjectLabels } from "@/server/projects/service";
import { loadLearnerPath } from "@/server/progress/learner-context";
import { recordLessonVisit } from "@/server/progress/service";
import { logEvent } from "@/server/observability/log";

type Props = { params: Promise<{ pathSlug: string; courseSlug: string; moduleSlug: string; lessonSlug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await params;
  const { path } = await loadLearnerPath(p.pathSlug);
  const loc = locateLesson(path, p.courseSlug, p.moduleSlug, p.lessonSlug);
  return { title: loc?.lesson.title ?? "Lesson" };
}

/**
 * Lesson page. Access is checked in layers: signed in + onboarded (layout and
 * loadLearnerPath), the full slug hierarchy (locateLesson), enrolment and prerequisites
 * (computePathProgress), and again by RLS and the start/complete database functions.
 */
export default async function LessonPage({ params }: Props) {
  const p = await params;
  const { viewer, path, progress, canStudy } = await loadLearnerPath(p.pathSlug);
  const loc = locateLesson(path, p.courseSlug, p.moduleSlug, p.lessonSlug);
  if (!loc) notFound();

  const { course, module: mod, lesson } = loc;
  const state = progress.lessons[lesson.id];
  const locked = state?.locked ?? false;
  const courseHref = routes.learnCourse(path.slug, course.slug);
  const courseState = progress.courses[course.id];

  const crumbs = (
    <Breadcrumbs
      items={[
        { label: path.title, href: routes.learnPath(path.slug) },
        { label: course.title, href: courseHref },
        { label: mod.title, href: routes.learnModule(path.slug, course.slug, mod.slug) },
        { label: lesson.title },
      ]}
    />
  );

  // Not enrolled, or locked: explain why instead of showing the lesson.
  if (!canStudy || locked) {
    return (
      <div className="site-container max-w-3xl py-12">
        {crumbs}
        <h1 className="mb-6 text-[clamp(1.8rem,1.3rem+2vw,2.5rem)]">{lesson.title}</h1>
        {!canStudy ? (
          <EnrolPrompt pathSlug={path.slug} pathTitle={path.title} />
        ) : (
          <div className="grid gap-4">
            <Callout variant="hint" title="This lesson is locked." role="status">
              Complete {courseState?.blockedBy.join(" and ") || "the earlier lessons"} to unlock it.
            </Callout>
            <div className="flex flex-wrap gap-3">
              {progress.current && (
                <Link className="btn btn--primary" href={routes.lesson(path.slug, progress.current.courseSlug, progress.current.moduleSlug, progress.current.lessonSlug)}>
                  Go to your next lesson
                </Link>
              )}
              <Link className="btn btn--ghost" href={routes.learnPath(path.slug)}>Back to the roadmap</Link>
            </div>
          </div>
        )}
      </div>
    );
  }

  const lessonIdsBy = (type: string) => course.modules.flatMap((m) => m.lessons.filter((l) => l.completionType === type).map((l) => l.id));
  // Record the visit alongside the content queries: creates the progress row once (started_at),
  // keeps completion, and only refreshes the last-accessed time at most once a minute.
  const visitP = recordLessonVisit(lesson.id);
  const [detail, assessments, allExercises, challenges, resources, assessmentLabels, challengeLabels, projects, projectLabels] = await Promise.all([
    getLessonDetail(lesson.id),
    getLessonAssessments(viewer.id, lesson.id),
    getLessonExercises(lesson.id),
    getLessonChallenges(viewer.id, lesson.id),
    getLessonResources(lesson.id),
    getAssessmentLabels(viewer.id, lessonIdsBy("assessment")),
    getChallengeLabels(viewer.id, lessonIdsBy("challenge")),
    getLessonProjects(viewer, lesson.id),
    getProjectLabels(viewer, lessonIdsBy("project")),
  ]);
  if (!detail) notFound();
  // Exercises that aren't SQL challenges are still structure only (later phases).
  const exercises = allExercises.filter((e) => e.type !== "sql");
  const parsed = parseContent(detail.content);
  const datasets = parsed.blocks.some((b) => b.type === "sql_practice") ? await listDatasets() : [];

  const visitStatus = await visitP;
  const completed = (visitStatus ?? state?.status) === "completed";

  const hasContent = parsed.blocks.length > 0;
  const manual = detail.completionType === "manual";
  const byAssessment = detail.completionType === "assessment";
  const byChallenge = detail.completionType === "challenge";
  const byProject = detail.completionType === "project";
  if (byProject && !projects.length) logEvent("warn", "lesson.project_lesson_has_no_published_project", { lessonId: lesson.id });
  if (byChallenge && !challenges.length) logEvent("warn", "lesson.challenge_lesson_has_no_published_sql_challenges", { lessonId: lesson.id });
  if (!hasContent && !assessments.length) logEvent("warn", "lesson.published_lesson_has_no_renderable_content", { lessonId: lesson.id });
  if (byAssessment && !assessments.some((a) => a.questionCount > 0)) {
    logEvent("warn", "lesson.assessment_lesson_has_no_usable_published_assessment", { lessonId: lesson.id });
  }
  const lessonRef = { pathSlug: path.slug, courseSlug: course.slug, moduleSlug: mod.slug, lessonSlug: lesson.slug };

  // Previous / next across modules and courses. A next lesson the learner can't open yet
  // (e.g. the first lesson of a locked course) is shown without a link.
  const nextLocked = loc.next ? (progress.lessons[loc.next.lessonId]?.locked ?? false) : false;
  const nextLink = loc.next && !nextLocked ? { title: loc.next.title, href: loc.next.href } : null;

  // Course hand-off once the course is complete.
  let handoff: CourseHandoff | null = null;
  if (courseState?.state === "completed") {
    const nextCourse = courseAfter(path, course.id);
    const ncState = nextCourse ? progress.courses[nextCourse.id] : undefined;
    const ncLesson = ncState?.nextLesson;
    handoff = {
      courseTitle: course.title,
      reviewHref: firstLessonOf(path, course)?.href ?? null,
      roadmapHref: routes.learnPath(path.slug),
      dashboardHref: routes.dashboard,
      pathTitle: path.title,
      pathComplete: progress.isComplete,
      nextCourse:
        nextCourse && ncState
          ? {
              title: nextCourse.title,
              href: ncLesson
                ? routes.lesson(path.slug, ncLesson.courseSlug, ncLesson.moduleSlug, ncLesson.lessonSlug)
                : (firstLessonOf(path, nextCourse)?.href ?? null),
              locked: ncState.locked,
              blockedBy: ncState.blockedBy,
              hasContent: ncState.hasContent,
            }
          : null,
    };
  }

  const meta = [
    LESSON_TYPE_LABELS[lesson.lessonType],
    formatMinutes(lesson.estimatedMinutes) && `≈ ${formatMinutes(lesson.estimatedMinutes)} (estimate)`,
  ].filter(Boolean);

  const contents = (
    <CourseContents pathSlug={path.slug} course={course} progress={progress} currentLessonId={lesson.id} notes={{ ...assessmentLabels, ...challengeLabels, ...projectLabels }} />
  );

  return (
    <div className="site-container py-10" data-topic={course.theme ?? undefined}>
      {crumbs}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start [&>*]:min-w-0">
        <article aria-labelledby="lesson-title" className="mx-auto w-full max-w-3xl lg:mx-0">
          <header className="mb-8 grid gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Link className="tag tag--topic hover:underline" href={courseHref}>{course.title}</Link>
              <span className="tag">{mod.title}</span>
              {!lesson.isRequired && <span className="tag">Optional</span>}
              {completed && (
                <span className="tag" style={{ color: "var(--success)", background: "var(--success-soft)", borderColor: "transparent" }}>✓ Completed</span>
              )}
            </div>
            <div>
              <p className="m-0 font-code text-xs text-subtle">
                Lesson {loc.courseIndex} of {loc.courseTotal} in this course · {meta.join(" · ")}
              </p>
              <h1 id="lesson-title" className="mt-2 text-[clamp(1.9rem,1.3rem+2.4vw,2.75rem)]">{lesson.title}</h1>
              {lesson.summary && <p className="mt-3 text-lg text-muted">{lesson.summary}</p>}
            </div>
            {courseState?.hasContent && (
              <ProgressBar
                value={courseState.percent}
                theme={course.theme}
                label="Course progress"
                detail={`${courseState.completedLessons}/${courseState.totalLessons} lessons · ${courseState.percent}%`}
              />
            )}
            <details className="card p-4 lg:hidden">
              <summary className="cursor-pointer font-medium">Course contents</summary>
              <nav aria-label="Course contents" className="mt-4">{contents}</nav>
            </details>
          </header>

          {(hasContent || !assessments.length) && (
            <LessonContent content={detail.content} resources={resources} datasets={datasets} draftScope={`${viewer.id}:${lesson.id}`} />
          )}

          {projects.length > 0 && (
            <div className="mt-10 grid gap-6">
              {projects.map((pr) => <ProjectCard key={pr.id} project={pr} completesLesson={byProject} />)}
            </div>
          )}

          {challenges.length > 0 && <ChallengeList challenges={challenges} lesson={lessonRef} completesLesson={byChallenge} />}

          {assessments.length > 0 && (
            <div className="mt-10 grid gap-6">
              {assessments.map((a) => (
                <AssessmentCard key={a.id} assessment={a} lesson={lessonRef} completesLesson={byAssessment} />
              ))}
            </div>
          )}

          {exercises.length > 0 && (
            <section aria-labelledby="practice-heading" className="mt-10">
              <h2 id="practice-heading" className="mb-3 text-xl">Practise this lesson</h2>
              <ul className="m-0 grid list-none gap-3 p-0">
                {exercises.map((e) => (
                  <li key={e.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
                    <span><b>Exercise:</b> {e.title} <span className="text-muted">· {e.type.toUpperCase()}</span></span>
                    <span className="tag whitespace-normal">Graded exercises arrive in a later phase</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <footer className="mt-12 grid gap-6 border-t border-line pt-8">
            <CompleteLessonForm
              lessonId={lesson.id}
              pathSlug={path.slug}
              alreadyCompleted={completed}
              canComplete={hasContent && manual}
              blockedReason={
                byAssessment
                  ? "Pass the required assessment above to complete this lesson."
                  : byChallenge
                    ? "Pass every required SQL challenge above to complete this lesson."
                  : byProject
                    ? "This lesson completes when your project submission passes review."
                  : !hasContent
                    ? "This lesson can’t be completed until its content is published."
                    : "This lesson is completed by finishing its activity."
              }
              next={nextLink}
              courseHref={courseHref}
              handoff={handoff}
              showHandoff={completed && loc.lastInCourse}
            />
            <nav aria-label="Previous and next lesson" className="grid gap-3 text-sm sm:grid-cols-2">
              {loc.previous ? (
                <Link className="card card--hover grid gap-0.5 p-4" href={loc.previous.href}>
                  <span className="font-code text-xs text-subtle">← Previous{loc.previous.sameCourse ? "" : " (previous course)"}</span>
                  <span className="font-medium text-ink">{loc.previous.title}</span>
                </Link>
              ) : <span className="hidden sm:block" />}
              {loc.next &&
                (nextLink ? (
                  <Link className="card card--hover grid gap-0.5 p-4 text-right" href={nextLink.href}>
                    <span className="font-code text-xs text-subtle">{loc.next.sameCourse ? "Next" : "Next course"} →</span>
                    <span className="font-medium text-ink">{loc.next.title}</span>
                  </Link>
                ) : (
                  <div className="card grid gap-0.5 p-4 text-right">
                    <span className="font-code text-xs text-muted">{loc.next.sameCourse ? "Next" : "Next course"} · locked</span>
                    <span className="font-medium text-muted">{loc.next.title}</span>
                    <span className="text-xs text-muted">
                      Unlocks after {progress.courses[loc.next.courseId]?.blockedBy.join(" and ") || "the earlier lessons"}
                    </span>
                  </div>
                ))}
            </nav>
          </footer>
        </article>

        <aside className="hidden lg:sticky lg:top-24 lg:block" aria-label="Course contents">
          <div className="card grid max-h-[calc(100vh-8rem)] gap-4 overflow-y-auto p-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="m-0 text-base">Course contents</h2>
              <Link className="link text-xs" href={courseHref}>Overview</Link>
            </div>
            {contents}
          </div>
        </aside>
      </div>
    </div>
  );
}
