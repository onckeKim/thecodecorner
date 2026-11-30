import Link from "next/link";

import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { CourseOutline, PathProgress } from "@/types/domain";

import { StatusIcon } from "./status-icon";

type LessonNavState = "completed" | "current" | "available" | "locked";

const STATE_TEXT: Record<LessonNavState, string> = {
  completed: "Completed",
  current: "Current lesson",
  available: "Available",
  locked: "Locked",
};

/**
 * Course contents for the lesson page: every module and lesson with its state
 * (completed / current / available / locked). Locked lessons are not links.
 */
export function CourseContents({
  pathSlug,
  course,
  progress,
  currentLessonId,
  notes = {},
}: {
  pathSlug: string;
  course: CourseOutline;
  progress: PathProgress;
  currentLessonId: string;
  /** Extra per-lesson status, e.g. assessment state ("Passed · best 92%"). */
  notes?: Record<string, string>;
}) {
  return (
    <ol className="m-0 grid list-none gap-4 p-0">
      {course.modules.map((mod, mi) => {
        const ms = progress.modules[mod.id];
        return (
          <li key={mod.id} className="grid gap-1.5">
            <div className="flex items-baseline justify-between gap-2 px-1">
              <span className="text-sm font-semibold text-ink">
                <span className="font-code text-xs text-subtle">M{mi + 1} </span>
                {mod.title}
              </span>
              {ms && <span className="flex-none font-code text-xs text-subtle">{ms.completedLessons}/{ms.totalLessons}</span>}
            </div>
            {mod.lessons.length ? (
              <ol className="m-0 grid list-none gap-0.5 p-0">
                {mod.lessons.map((lesson, li) => {
                  const ls = progress.lessons[lesson.id];
                  const state: LessonNavState =
                    lesson.id === currentLessonId ? "current" : ls?.locked ? "locked" : ls?.status === "completed" ? "completed" : "available";
                  const inner = (
                    <>
                      <StatusIcon status={ls?.status ?? "not_started"} locked={state === "locked"} index={li + 1} />
                      <span className="min-w-0 flex-1 text-sm leading-snug">
                        {lesson.title}
                        {!lesson.isRequired && <span className="text-subtle"> · optional</span>}
                        {notes[lesson.id] && <span className="block text-xs text-subtle">{notes[lesson.id]}</span>}
                      </span>
                      <span className="sr-only">({STATE_TEXT[state]})</span>
                    </>
                  );
                  const cls = "flex items-center gap-2.5 rounded-[var(--radius-sm)] border px-2 py-1.5";
                  return (
                    <li key={lesson.id}>
                      {state === "current" ? (
                        <span aria-current="page" className={cn(cls, "border-accent bg-accent-soft font-medium text-ink")}>{inner}</span>
                      ) : state === "locked" ? (
                        <span className={cn(cls, "border-transparent text-subtle opacity-75")}>{inner}</span>
                      ) : (
                        <Link
                          href={routes.lesson(pathSlug, course.slug, mod.slug, lesson.slug)}
                          className={cn(cls, "border-transparent text-muted transition-colors hover:border-line hover:bg-page-alt hover:text-ink")}
                        >
                          {inner}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="px-1 text-xs text-subtle">No lessons published yet.</p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
