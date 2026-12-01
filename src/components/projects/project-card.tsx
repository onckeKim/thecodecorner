import Link from "next/link";

import { primaryAction } from "@/lib/projects/state";
import { routes } from "@/lib/routes";
import { pluralise } from "@/lib/utils";
import { PROJECT_TYPE_LABELS, type ProjectListItem } from "@/server/projects/service";

import { ProjectStatusBadge } from "./project-status-badge";

const LEVEL = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" } as const;

/** A project in a list (/projects) or on its lesson page. */
export function ProjectCard({ project: p, headingLevel = 2, completesLesson = false }: { project: ProjectListItem; headingLevel?: 2 | 3; completesLesson?: boolean }) {
  const H = `h${headingLevel}` as const;
  const s = p.status;
  const action = primaryAction(s);
  const href = `${routes.projects}/${p.slug}`;
  const facts = [
    PROJECT_TYPE_LABELS[p.type],
    p.level && LEVEL[p.level],
    p.estimatedHours && (p.estimatedHoursMax ? `≈ ${p.estimatedHours}–${p.estimatedHoursMax} hours (estimate)` : `≈ ${pluralise(p.estimatedHours, "hour")} (estimate)`),
    p.location?.courseTitle,
  ].filter(Boolean) as string[];
  return (
    <article className="card grid gap-4" aria-labelledby={`project-${p.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="tag tag--topic">Practical project</span>
        <span className="tag">{p.required ? (completesLesson ? "Required to complete this lesson" : "Required") : "Optional"}</span>
        <ProjectStatusBadge state={s.state} closed={s.closed} />
      </div>
      <div>
        <H id={`project-${p.id}`} className="m-0 text-xl">
          <Link className="hover:underline" href={href}>{p.title}</Link>
        </H>
        {p.summary && <p className="mt-2 mb-0 text-muted">{p.summary}</p>}
      </div>
      <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 font-code text-xs text-subtle">
        {facts.map((f) => <li key={f}>{f}</li>)}
        {s.submissionsUsed > 0 && <li>{pluralise(s.submissionsUsed, "submission")}</li>}
        {s.latest?.scorePercent != null && <li>Latest score {Number(s.latest.scorePercent)}%</li>}
      </ul>
      {s.state === "locked" && p.lockedReason && <p className="m-0 text-sm text-muted">🔒 {p.lockedReason}</p>}
      {action && (
        <div>
          <Link className={`btn ${action.kind === "view" ? "btn--ghost" : "btn--primary"}`} href={action.kind === "view" ? `${href}#status` : href}>
            {action.kind === "start" ? "View brief & start" : action.label}
          </Link>
        </div>
      )}
    </article>
  );
}
