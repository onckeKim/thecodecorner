import Link from "next/link";

import { routes } from "@/lib/routes";
import type { PathOutline, PathProgress } from "@/types/domain";

const CTA = { start: "Start lesson", resume: "Resume lesson", next: "Start next lesson" } as const;
const EYEBROW = { start: "Start here", resume: "Pick up where you left off", next: "Your next lesson" } as const;

/** The primary dashboard action: the lesson the learner should continue with. */
export function ContinueLearning({ path, progress }: { path: PathOutline; progress: PathProgress }) {
  const current = progress.current;
  const theme = path.courses.find((c) => c.id === current?.courseId)?.theme ?? undefined;

  if (progress.isComplete) {
    return (
      <section aria-labelledby="continue-heading" className="card grid content-start gap-4 border-t-[3px] border-t-success">
        <span className="eyebrow">Path complete</span>
        <h2 id="continue-heading" className="text-2xl">You’ve completed the {path.title} path 🎉</h2>
        <p className="text-muted">
          Every course, both practical projects and the capstone are done. You can revisit any lesson, or look back at your project feedback, at any time.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link className="btn btn--primary" href={routes.projects}>View your projects</Link>
          <Link className="btn btn--ghost" href={routes.learnPath(path.slug)}>Review the roadmap</Link>
          <Link className="btn btn--ghost" href={routes.paths}>Browse learning paths</Link>
        </div>
      </section>
    );
  }

  if (!current) {
    return (
      <section aria-labelledby="continue-heading" className="card grid content-start gap-4">
        <span className="eyebrow">Continue learning</span>
        <h2 id="continue-heading" className="text-2xl">Your next lesson isn’t available yet</h2>
        <p className="text-muted">The remaining content is locked or hasn’t been published yet. Check the roadmap to see what’s needed.</p>
        <div>
          <Link className="btn btn--ghost" href={routes.learnPath(path.slug)}>View the roadmap</Link>
        </div>
      </section>
    );
  }

  const href = routes.lesson(path.slug, current.courseSlug, current.moduleSlug, current.lessonSlug);
  return (
    <section aria-labelledby="continue-heading" className="card topic-card grid content-start gap-4" data-topic={theme}>
      <span className="eyebrow">{EYEBROW[current.reason]}</span>
      <div className="flex flex-wrap items-center gap-2">
        <span className="tag tag--topic">{current.courseTitle}</span>
        <span className="tag">{current.moduleTitle}</span>
      </div>
      <h2 id="continue-heading" className="text-[clamp(1.4rem,1.15rem+1vw,1.85rem)]">{current.title}</h2>
      <div>
        <Link className="btn btn--primary" href={href}>
          {CTA[current.reason]}<span className="sr-only">: {current.title}</span> →
        </Link>
      </div>
    </section>
  );
}
