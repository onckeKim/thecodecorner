import "server-only";

import { notFound, redirect } from "next/navigation";

import { locateLesson } from "@/lib/curriculum/navigation";
import { routes } from "@/lib/routes";
import { loadLearnerPath } from "@/server/progress/learner-context";

import { getAttemptView } from "./service";

export type AttemptRouteParams = { pathSlug: string; courseSlug: string; moduleSlug: string; lessonSlug: string; attemptId: string };

/**
 * Loads an attempt for the assessment routes and validates everything on the server:
 * signed in + onboarded (loadLearnerPath), the full path → course → module → lesson
 * hierarchy, enrolment and locks, ownership (get_assessment_attempt only returns the
 * learner's own attempts) and that the attempt belongs to an assessment of THIS lesson.
 */
export async function loadAttemptContext(p: AttemptRouteParams) {
  const ctx = await loadLearnerPath(p.pathSlug);
  const loc = locateLesson(ctx.path, p.courseSlug, p.moduleSlug, p.lessonSlug);
  if (!loc) notFound();
  const lessonHref = routes.lesson(ctx.path.slug, loc.course.slug, loc.module.slug, loc.lesson.slug);
  if (!ctx.canStudy || ctx.progress.lessons[loc.lesson.id]?.locked) redirect(lessonHref);

  const view = await getAttemptView(p.attemptId);
  if (!view || view.assessment.lesson_id !== loc.lesson.id) notFound();

  const lessonRef = { pathSlug: ctx.path.slug, courseSlug: loc.course.slug, moduleSlug: loc.module.slug, lessonSlug: loc.lesson.slug };
  return { ...ctx, loc, view, lessonHref, lessonRef };
}
