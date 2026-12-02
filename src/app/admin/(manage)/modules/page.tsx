import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/admin/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { listModules } from "@/server/admin/curriculum";

export const metadata: Metadata = { title: "Modules" };

export default async function AdminModulesPage({ searchParams }: { searchParams: Promise<{ status?: string; course?: string }> }) {
  const sp = await searchParams;
  const status = ["draft", "published", "archived"].includes(sp.status ?? "") ? sp.status : undefined;
  const { modules, courses } = await listModules({ status, course: sp.course });
  return (
    <>
      <PageHeader eyebrow="Curriculum" title="Modules" description="Order modules on their course's page."
        actions={<Link className="btn btn--primary" href="/admin/modules/new">New module</Link>} />
      <form className="mb-4 flex flex-wrap items-end gap-3" role="search" aria-label="Filter modules">
        <div className="field"><label htmlFor="f-course">Course</label>
          <select id="f-course" name="course" className="input" defaultValue={sp.course ?? ""}><option value="">All courses</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></div>
        <div className="field"><label htmlFor="f-status">Status</label>
          <select id="f-status" name="status" className="input" defaultValue={status ?? ""}><option value="">Any</option><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></div>
        <button className="btn btn--ghost" type="submit">Filter</button>
      </form>
      {modules.length ? (
        <div className="table-wrap" tabIndex={0}>
          <table className="data">
            <caption className="sr-only">Modules</caption>
            <thead><tr><th scope="col">Module</th><th scope="col">Course</th><th scope="col">Lessons</th><th scope="col">Status</th></tr></thead>
            <tbody>
              {modules.map((m) => (
                <tr key={m.id}>
                  <td className="font-body font-medium"><Link className="link" href={`/admin/modules/${m.id}`}>{m.title}</Link></td>
                  <td className="text-muted">{m.courseTitle}</td>
                  <td>{m.lessons}</td>
                  <td><StatusBadge status={m.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="No modules match" />
      )}
    </>
  );
}
