import type { Metadata } from "next";
import Link from "next/link";

import { Pagination, pageFrom } from "@/components/admin/pagination";
import { StatusBadge } from "@/components/admin/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { listLessons, moduleOptions } from "@/server/admin/curriculum";

export const metadata: Metadata = { title: "Lessons" };
const PAGE = 25;

export default async function AdminLessonsPage({ searchParams }: { searchParams: Promise<{ status?: string; module?: string; q?: string; page?: string }> }) {
  const sp = await searchParams;
  const status = ["draft", "published", "archived"].includes(sp.status ?? "") ? sp.status : undefined;
  const page = pageFrom(sp.page);
  const q = (sp.q ?? "").slice(0, 80);
  const [{ lessons, total }, modules] = await Promise.all([listLessons({ status, module: sp.module, q, page, pageSize: PAGE }), moduleOptions()]);
  return (
    <>
      <PageHeader eyebrow="Curriculum" title="Lessons" description="Order lessons on their module's page." actions={<Link className="btn btn--primary" href="/admin/lessons/new">New lesson</Link>} />
      <form className="mb-4 flex flex-wrap items-end gap-3" role="search" aria-label="Find lessons">
        <div className="field"><label htmlFor="f-q">Search</label><input id="f-q" name="q" className="input" defaultValue={q} placeholder="Title or slug" /></div>
        <div className="field"><label htmlFor="f-m">Module</label>
          <select id="f-m" name="module" className="input" defaultValue={sp.module ?? ""}><option value="">All modules</option>{modules.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select></div>
        <div className="field"><label htmlFor="f-s">Status</label>
          <select id="f-s" name="status" className="input" defaultValue={status ?? ""}><option value="">Any</option><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></div>
        <button className="btn btn--ghost" type="submit">Search</button>
      </form>
      {lessons.length ? (
        <div className="table-wrap" tabIndex={0}>
          <table className="data">
            <caption className="sr-only">Lessons</caption>
            <thead><tr><th scope="col">Lesson</th><th scope="col">Course › Module</th><th scope="col">Completed by</th><th scope="col">Status</th></tr></thead>
            <tbody>
              {lessons.map((l) => (
                <tr key={l.id}>
                  <td className="font-body font-medium"><Link className="link" href={`/admin/lessons/${l.id}`}>{l.title}</Link></td>
                  <td className="text-muted">{l.context}</td>
                  <td>{l.completion_type}</td>
                  <td><StatusBadge status={l.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title={q || status || sp.module ? "No lessons match this search" : "No lessons yet"} />
      )}
      <Pagination page={page} pageSize={PAGE} total={total} basePath="/admin/lessons" params={{ status, module: sp.module, q }} />
    </>
  );
}
