import type { Metadata } from "next";

import { ProjectCard } from "@/components/projects/project-card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PROJECT_GROUPS, projectGroup } from "@/lib/projects/state";
import { requireOnboardedViewer } from "@/server/auth/session";
import { listProjectsForViewer } from "@/server/projects/service";

export const metadata: Metadata = { title: "Projects" };

/** All practical projects, grouped by the learner's state (from the central project-state logic). */
export default async function ProjectsPage() {
  const viewer = await requireOnboardedViewer();
  const projects = await listProjectsForViewer(viewer);
  const groups = PROJECT_GROUPS.map((g) => ({ ...g, items: projects.filter((p) => projectGroup(p.status) === g.key) })).filter((g) => g.items.length);

  return (
    <div className="site-container py-12">
      <PageHeader
        eyebrow="Projects"
        title="Practical projects"
        description="Apply what you’ve learned to realistic business briefs. Each project is reviewed by a person against a published rubric."
      />
      {groups.length ? (
        <div className="grid gap-10">
          {groups.map((g) => (
            <section key={g.key} aria-labelledby={`group-${g.key}`} className="grid gap-4">
              <h2 id={`group-${g.key}`} className="m-0 text-xl">
                {g.title} <span className="font-code text-sm text-subtle">({g.items.length})</span>
              </h2>
              <div className="grid gap-5">
                {g.items.map((p) => <ProjectCard key={p.id} project={p} headingLevel={3} />)}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <EmptyState title="No projects yet" description="Projects will appear here once they’re published." />
      )}
    </div>
  );
}
