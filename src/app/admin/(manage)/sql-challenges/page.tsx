import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/admin/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { listChallenges } from "@/server/admin/sql";

export const metadata: Metadata = { title: "SQL challenges" };

export default async function AdminChallengesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const sp = await searchParams;
  const status = ["draft", "published", "archived"].includes(sp.status ?? "") ? sp.status : undefined;
  const rows = await listChallenges({ status });
  return (
    <>
      <PageHeader eyebrow="Activities" title="SQL challenges" description="Graded on the server against a protected expected result. Order challenges on their lesson's challenge list."
        actions={<Link className="btn btn--primary" href="/admin/sql-challenges/new">New challenge</Link>} />
      <form className="mb-4 flex flex-wrap items-end gap-3" aria-label="Filter challenges">
        <div className="field"><label htmlFor="f-s">Status</label>
          <select id="f-s" name="status" className="input" defaultValue={status ?? ""}><option value="">Any</option><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></div>
        <button className="btn btn--ghost" type="submit">Filter</button>
      </form>
      {rows.length ? (
        <div className="table-wrap" tabIndex={0}>
          <table className="data">
            <caption className="sr-only">SQL challenges</caption>
            <thead><tr><th scope="col">Challenge</th><th scope="col">Lesson</th><th scope="col">Dataset</th><th scope="col">Attempts (passed)</th><th scope="col">Status</th></tr></thead>
            <tbody>{rows.map((c) => (
              <tr key={c.id}>
                <td className="font-body font-medium"><Link className="link" href={`/admin/sql-challenges/${c.id}`}>{c.title}</Link>{!c.required_for_completion && <span className="block text-xs text-muted">optional</span>}</td>
                <td className="text-muted">{c.lessonTitle}</td><td>{c.datasetLabel}</td><td>{c.attempts} ({c.passes})</td><td><StatusBadge status={c.status} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <EmptyState title="No challenges match" />}
    </>
  );
}
