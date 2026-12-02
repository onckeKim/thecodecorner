import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/admin/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { listAssessments } from "@/server/admin/assessments";

export const metadata: Metadata = { title: "Assessments" };

export default async function AdminAssessmentsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const sp = await searchParams;
  const status = ["draft", "published", "archived"].includes(sp.status ?? "") ? sp.status : undefined;
  const rows = await listAssessments({ status });
  return (
    <>
      <PageHeader eyebrow="Activities" title="Assessments" description="Quizzes and knowledge checks. Answer keys are stored separately and only administrators can read them."
        actions={<Link className="btn btn--primary" href="/admin/assessments/new">New assessment</Link>} />
      <form className="mb-4 flex flex-wrap items-end gap-3" aria-label="Filter assessments">
        <div className="field"><label htmlFor="f-s">Status</label>
          <select id="f-s" name="status" className="input" defaultValue={status ?? ""}><option value="">Any</option><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></div>
        <button className="btn btn--ghost" type="submit">Filter</button>
      </form>
      {rows.length ? (
        <div className="table-wrap" tabIndex={0}>
          <table className="data">
            <caption className="sr-only">Assessments</caption>
            <thead><tr><th scope="col">Assessment</th><th scope="col">Lesson</th><th scope="col">Questions</th><th scope="col">Pass mark</th><th scope="col">Submitted attempts</th><th scope="col">Status</th></tr></thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td className="font-body font-medium"><Link className="link" href={`/admin/assessments/${a.id}`}>{a.title}</Link>{!a.required_for_completion && <span className="block text-xs text-muted">optional</span>}</td>
                  <td className="text-muted">{a.lessonTitle}</td>
                  <td>{a.questions}</td>
                  <td>{a.pass_mark_percent}%</td>
                  <td>{a.attempts}</td>
                  <td><StatusBadge status={a.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="No assessments match" />
      )}
    </>
  );
}
