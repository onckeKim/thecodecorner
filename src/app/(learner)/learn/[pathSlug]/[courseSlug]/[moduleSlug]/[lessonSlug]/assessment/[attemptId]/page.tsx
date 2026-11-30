import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AssessmentRunner } from "@/components/assessment/assessment-runner";
import { Breadcrumbs } from "@/components/curriculum/breadcrumbs";
import { routes } from "@/lib/routes";
import { loadAttemptContext, type AttemptRouteParams } from "@/server/assessment/context";

type Props = { params: Promise<AttemptRouteParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { view } = await loadAttemptContext(await params);
  return { title: view.assessment.title };
}

/** Takes (or resumes) an attempt. Submitted attempts go straight to their result. */
export default async function AttemptPage({ params }: Props) {
  const p = await params;
  const { path, loc, view, lessonHref, lessonRef } = await loadAttemptContext(p);
  if (view.attempt.status === "submitted") {
    redirect(routes.assessmentResult(lessonRef.pathSlug, lessonRef.courseSlug, lessonRef.moduleSlug, lessonRef.lessonSlug, view.attempt.id));
  }

  return (
    <div className="site-container max-w-3xl py-10" data-topic={loc.course.theme ?? undefined}>
      <Breadcrumbs
        items={[
          { label: path.title, href: routes.learnPath(path.slug) },
          { label: loc.course.title, href: routes.learnCourse(path.slug, loc.course.slug) },
          { label: loc.lesson.title, href: lessonHref },
          { label: `Attempt ${view.attempt.attempt_number}` },
        ]}
      />
      <h1 className="mb-6 text-[clamp(1.7rem,1.2rem+2vw,2.4rem)]">{view.assessment.title}</h1>
      <AssessmentRunner
        attemptId={view.attempt.id}
        attemptNumber={view.attempt.attempt_number}
        title={view.assessment.title}
        passMark={view.assessment.pass_mark_percent}
        questions={view.questions}
        expiresAt={view.attempt.expires_at}
        serverNow={view.server_now}
        lessonRef={lessonRef}
        lessonHref={lessonHref}
      />
    </div>
  );
}
