import Link from "next/link";

import { ProgressBar } from "@/components/ui/progress-bar";
import { routes } from "@/lib/routes";
import { SQL_CATEGORY_LABELS } from "@/lib/sql/types";
import { levelLabel } from "@/lib/utils";
import type { ChallengeSummary } from "@/server/sql/service";

type LessonRef = { pathSlug: string; courseSlug: string; moduleSlug: string; lessonSlug: string };

/** The lesson's SQL challenges with the learner's state and required-challenge progress. */
export function ChallengeList({ challenges, lesson, completesLesson }: { challenges: ChallengeSummary[]; lesson: LessonRef; completesLesson: boolean }) {
  const required = challenges.filter((c) => c.required);
  const done = required.filter((c) => c.passed).length;
  return (
    <section aria-labelledby="challenges-heading" className="mt-10 grid gap-4" data-topic="sql">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="challenges-heading" className="m-0 text-xl">SQL challenges</h2>
        <span className="font-code text-xs text-subtle">Ubuntu Logistics dataset · graded on submit</span>
      </div>
      {required.length > 0 && (
        <ProgressBar
          value={(done / required.length) * 100}
          label={completesLesson ? "Required challenges (complete them all to finish this lesson)" : "Required challenges"}
          detail={`${done} of ${required.length} completed`}
        />
      )}
      <ol className="m-0 grid list-none gap-3 p-0">
        {challenges.map((c, i) => {
          const href = routes.challenge(lesson.pathSlug, lesson.courseSlug, lesson.moduleSlug, lesson.lessonSlug, c.slug);
          const status = c.passed ? "✓ Passed" : c.attempts ? `Not passed yet · ${c.attempts} attempt${c.attempts === 1 ? "" : "s"}` : "Not started";
          return (
            <li key={c.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0 flex-1">
                <span className="font-code text-xs text-subtle">Challenge {i + 1} · {c.required ? "Required" : "Optional"}{c.category ? ` · ${SQL_CATEGORY_LABELS[c.category] ?? c.category}` : ""}{c.level ? ` · ${levelLabel(c.level)}` : ""}</span>
                <h3 className="m-0 text-base">{c.title}</h3>
                <span className={c.passed ? "text-sm font-medium text-success" : "text-sm text-muted"}>{status}</span>
              </div>
              <Link className={c.passed ? "btn btn--ghost btn--sm" : "btn btn--primary btn--sm"} href={href}>
                {c.passed ? "Review" : c.attempts ? "Continue" : "Start"}<span className="sr-only"> challenge: {c.title}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
