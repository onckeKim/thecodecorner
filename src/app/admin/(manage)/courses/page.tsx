import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/admin/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { listCourses } from "@/server/admin/curriculum";

export const metadata: Metadata = { title: "Courses" };

type Props = { searchParams: Promise<{ status?: string; path?: string }> };

export default async function AdminCoursesPage({ searchParams }: Props) {
  const sp = await searchParams;
  const status = ["draft", "published", "archived"].includes(sp.status ?? "") ? sp.status : undefined;
  const { courses, paths } = await listCourses({ status, path: sp.path });
  return (
    <>
      <PageHeader eyebrow="Curriculum" title="Courses" description="Order courses on their learning path's page."
        actions={<Link className="btn btn--primary" href="/admin/courses/new">New course</Link>} />
      <form className="mb-4 flex flex-wrap items-end gap-3" role="search" aria-label="Filter courses">
        <div className="field"><label htmlFor="f-path">Path</label>
          <select id="f-path" name="path" className="input" defaultValue={sp.path ?? ""}><option value="">All paths</option>{paths.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select></div>
        <div className="field"><label htmlFor="f-status">Status</label>
          <select id="f-status" name="status" className="input" defaultValue={status ?? ""}><option value="">Any</option><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></div>
        <button className="btn btn--ghost" type="submit">Filter</button>
      </form>
      {courses.length ? (
        <div className="table-wrap" tabIndex={0}>
          <table className="data">
            <caption className="sr-only">Courses</caption>
            <thead><tr><th scope="col">Course</th><th scope="col">Path</th><th scope="col">Modules</th><th scope="col">Requires</th><th scope="col">Status</th></tr></thead>
            <tbody>
              {courses.map((c) => (
                <tr key={c.id}>
                  <td className="font-body font-medium"><Link className="link" href={`/admin/courses/${c.id}`}>{c.title}</Link></td>
                  <td className="text-muted">{c.pathTitle}</td>
                  <td>{c.modules}</td>
                  <td className="text-muted">{c.requires.join(", ") || "—"}</td>
                  <td><StatusBadge status={c.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="No courses match" description="Try another filter, or create a course." />
      )}
    </>
  );
}
