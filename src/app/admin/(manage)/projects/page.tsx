import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/admin/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { listProjectsAdmin } from "@/server/admin/projects";

export const metadata: Metadata = { title: "Projects" };

export default async function AdminProjectsPage() {
  const rows = await listProjectsAdmin();
  return (
    <>
      <PageHeader eyebrow="Activities" title="Projects" description="Practical projects and capstones: brief, deliverables, rubric, critical requirements and pass settings."
        actions={<Link className="btn btn--primary" href="/admin/projects/new">New project</Link>} />
      {rows.length ? (
        <div className="table-wrap" tabIndex={0}>
          <table className="data">
            <caption className="sr-only">Projects</caption>
            <thead><tr><th scope="col">Project</th><th scope="col">Kind</th><th scope="col">Lesson</th><th scope="col">Pass mark</th><th scope="col">Submissions (awaiting)</th><th scope="col">Status</th></tr></thead>
            <tbody>{rows.map((p) => (
              <tr key={p.id}>
                <td className="font-body font-medium"><Link className="link" href={`/admin/projects/${p.id}`}>{p.title}</Link></td>
                <td>{p.kind}</td><td className="text-muted">{p.lessonTitle}</td><td>{p.pass_mark_percent}%</td>
                <td>{p.submissions} ({p.awaiting})</td><td><StatusBadge status={p.status} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <EmptyState title="No projects yet" />}
    </>
  );
}
