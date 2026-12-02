import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/admin/status-badge";
import { PageHeader } from "@/components/ui/page-header";
import { getAdminReport, getCurriculumIssues, ISSUE_ROUTE } from "@/server/admin/reports";

export const metadata: Metadata = { title: "Curriculum health" };

/**
 * Configuration problems found by the same validation that guards publishing
 * (entity_publish_problems + assessment/SQL checks), grouped by severity.
 */
export default async function HealthPage() {
  const [issues, report] = await Promise.all([getCurriculumIssues(), getAdminReport()]);
  const published = issues.filter((i) => i.status === "published");
  const drafts = issues.filter((i) => i.status !== "published");
  const table = (rows: typeof issues, caption: string) => (
    <div className="table-wrap" tabIndex={0}>
      <table className="data">
        <caption className="sr-only">{caption}</caption>
        <thead><tr><th scope="col">Item</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col">Problem</th></tr></thead>
        <tbody>
          {rows.map((i, n) => (
            <tr key={`${i.entityId}-${n}`}>
              <td className="font-body font-medium"><Link className="link" href={`${ISSUE_ROUTE[i.entityType] ?? "/admin"}/${i.entityId}`}>{i.title}</Link></td>
              <td>{i.entityType === "exercise" ? "SQL challenge" : i.entityType}</td>
              <td><StatusBadge status={i.status} /></td>
              <td>{i.problem}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  const c = report.curriculum;
  return (
    <>
      <PageHeader eyebrow="Operations" title="Curriculum health" description="Ready = published with no problems. Problems on published items need fixing; drafts can't be published until theirs are fixed." />
      <section aria-label="Content status" className="mb-8 table-wrap" tabIndex={0}>
        <table className="data">
          <caption className="sr-only">Content by status</caption>
          <thead><tr><th scope="col">Content</th><th scope="col">Published</th><th scope="col">Draft</th><th scope="col">Archived</th></tr></thead>
          <tbody>{Object.entries(c).map(([k, v]) => <tr key={k}><td className="font-body capitalize">{k}</td><td>{v.published}</td><td>{v.draft}</td><td>{v.archived}</td></tr>)}</tbody>
        </table>
      </section>
      <section aria-labelledby="pub" className="mb-8 grid gap-3">
        <h2 id="pub" className="text-xl">Configuration issues on published content ({published.length})</h2>
        {published.length ? table(published, "Issues on published content") : <p className="text-sm text-muted">None. Every published lesson, assessment, SQL challenge and project passes validation.</p>}
      </section>
      <section aria-labelledby="dr" className="grid gap-3">
        <h2 id="dr" className="text-xl">Drafts that can&rsquo;t be published yet ({drafts.length})</h2>
        {drafts.length ? table(drafts, "Draft problems") : <p className="text-sm text-muted">No draft has outstanding problems.</p>}
      </section>
    </>
  );
}
