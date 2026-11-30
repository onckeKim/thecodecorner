import type { CourseStatus } from "@/types/domain";

const LABEL: Record<CourseStatus, string> = {
  completed: "Completed",
  in_progress: "In progress",
  available: "Not started",
  locked: "Locked",
};

/**
 * Course status as text (never colour alone), using the design system's level/tag styles.
 * "available" reads as "Not started"; the course can be opened.
 */
export function CourseStatusBadge({ state }: { state: CourseStatus }) {
  if (state === "completed") return <span className="level level--easy">✓ {LABEL[state]}</span>;
  if (state === "in_progress") return <span className="level level--medium">{LABEL[state]}</span>;
  if (state === "locked")
    return (
      <span className="tag gap-1.5">
        <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
        {LABEL[state]}
      </span>
    );
  return <span className="tag">{LABEL[state]}</span>;
}

export function courseStatusLabel(state: CourseStatus): string {
  return LABEL[state];
}
