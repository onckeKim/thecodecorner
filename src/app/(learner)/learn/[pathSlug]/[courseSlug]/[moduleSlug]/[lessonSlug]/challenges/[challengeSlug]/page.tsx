import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { Breadcrumbs } from "@/components/curriculum/breadcrumbs";
import { LessonContent } from "@/components/curriculum/lesson-content";
import { ChallengeView } from "@/components/sql/challenge-view";
import { locateLesson } from "@/lib/curriculum/navigation";
import { routes } from "@/lib/routes";
import { SQL_CATEGORY_LABELS } from "@/lib/sql/types";
import { levelLabel } from "@/lib/utils";
import { loadLearnerPath } from "@/server/progress/learner-context";
import { getChallenge } from "@/server/sql/service";

type Props = { params: Promise<{ pathSlug: string; courseSlug: string; moduleSlug: string; lessonSlug: string; challengeSlug: string }> };

async function load(p: Awaited<Props["params"]>) {
  const ctx = await loadLearnerPath(p.pathSlug);
  const loc = locateLesson(ctx.path, p.courseSlug, p.moduleSlug, p.lessonSlug);
  if (!loc) notFound();
  const lessonHref = routes.lesson(ctx.path.slug, loc.course.slug, loc.module.slug, loc.lesson.slug);
  // Locked or not enrolled: the lesson page explains why.
  if (!ctx.canStudy || ctx.progress.lessons[loc.lesson.id]?.locked) redirect(lessonHref);
  const challenge = await getChallenge(ctx.viewer.id, loc.lesson.id, p.challengeSlug);
  if (!challenge) notFound();
  return { ...ctx, loc, lessonHref, challenge };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { challenge } = await load(await params);
  return { title: challenge.title };
}

export default async function ChallengePage({ params }: Props) {
  const p = await params;
  const { viewer, path, loc, lessonHref, challenge: c } = await load(p);
  const href = (slug: string | null) => (slug ? routes.challenge(path.slug, loc.course.slug, loc.module.slug, loc.lesson.slug, slug) : null);
  const latest = c.history[0];

  return (
    <div className="site-container py-10" data-topic="sql">
      <Breadcrumbs
        items={[
          { label: path.title, href: routes.learnPath(path.slug) },
          { label: loc.course.title, href: routes.learnCourse(path.slug, loc.course.slug) },
          { label: loc.lesson.title, href: lessonHref },
          { label: c.title },
        ]}
      />
      <header className="mb-8 grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="tag tag--topic">SQL challenge</span>
          {c.category && <span className="tag">{SQL_CATEGORY_LABELS[c.category] ?? c.category}</span>}
          {c.level && <span className="tag">{levelLabel(c.level)}</span>}
          <span className="tag">{c.required ? "Required" : "Optional practice"}</span>
          {c.passed && (
            <span className="tag" style={{ color: "var(--success)", background: "var(--success-soft)", borderColor: "transparent" }}>✓ Passed</span>
          )}
        </div>
        <h1 className="m-0 text-[clamp(1.7rem,1.2rem+2vw,2.4rem)]">{c.title}</h1>
        <div className="max-w-[70ch]"><LessonContent content={c.instructions} /></div>
        <p className="m-0 text-xs text-subtle">
          Dataset: {c.dataset.name} v{c.dataset.version} (synthetic). “Run query” is for checking your work; “Submit challenge” is graded on our server.
        </p>
      </header>

      <ChallengeView
        exerciseId={c.id}
        userId={viewer.id}
        pathSlug={path.slug}
        dataset={c.dataset}
        starterSql={c.starterSql}
        initialSql={!c.passed && latest ? latest.sql : undefined}
        hints={c.hints}
        passed={c.passed}
        solutionAvailableAfterPass={c.solutionReveal === "after_pass"}
        history={c.history}
        maxAttempts={c.maxAttempts}
        nextHref={href(c.nextSlug)}
        lessonHref={lessonHref}
      />

      <nav aria-label="Challenges in this lesson" className="mt-12 flex flex-wrap justify-between gap-3 border-t border-line pt-6 text-sm">
        {c.previousSlug ? <Link className="link" href={href(c.previousSlug)!}>← Previous challenge</Link> : <Link className="link" href={lessonHref}>← Back to the lesson</Link>}
        {c.nextSlug ? <Link className="link" href={href(c.nextSlug)!}>Next challenge →</Link> : <Link className="link" href={lessonHref}>Back to the lesson →</Link>}
      </nav>
    </div>
  );
}
