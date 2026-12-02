import type { Metadata } from "next";
import Link from "next/link";

import { Pagination, pageFrom } from "@/components/admin/pagination";
import { ProjectStatusBadge } from "@/components/projects/project-status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { assertReviewer } from "@/server/auth/session";
import { getReviewList } from "@/server/projects/review";
import type { SubmissionStatus } from "@/types/database";

export const metadata: Metadata = { title: "Project reviews" };
const PAGE = 25;
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
const STATUSES: { value: SubmissionStatus; label: string }[] = [
  { value: "submitted", label: "Submitted (awaiting review)" }, { value: "under_review", label: "Under review" }, { value: "changes_requested", label: "Changes requested" },
  { value: "passed", label: "Passed" }, { value: "not_passed", label: "Not passed" },
];

type Props = { searchParams: Promise<{ status?: string; kind?: string; project?: string; page?: string }> };

/** Submission queue for reviewers and admins: waiting work first, with filters and pagination. */
export default async function ReviewQueuePage({ searchParams }: Props) {
  const viewer = await assertReviewer();
  const sp = await searchParams;
  const status = STATUSES.find((s) => s.value === sp.status)?.value;
  const kind = sp.kind === "capstone" || sp.kind === "practical" ? sp.kind : undefined;
  const project = /^[0-9a-f-]{36}$/.test(sp.project ?? "") ? sp.project : undefined;
  const page = pageFrom(sp.page);
  const supabase = await createClient();
  const [{ items, total }, projects] = await Promise.all([
    getReviewList(viewer.id, { status, kind, project, page, pageSize: PAGE }),
    supabase.from("projects").select("id, title").order("sort_order"),
  ]);
  return (
    <>
      <PageHeader eyebrow="Reviews" title="Project submissions" description="Awaiting review is shown by default, oldest first. Open a submission to download the files and score it against the rubric." />
      <form className="mb-4 flex flex-wrap items-end gap-3" aria-label="Filter submissions">
        <div className="field"><label htmlFor="f-st">Status</label>
          <select id="f-st" name="status" className="input" defaultValue={status ?? ""}><option value="">Awaiting review (submitted or under review)</option>{STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></div>
        <div className="field"><label htmlFor="f-k">Kind</label>
          <select id="f-k" name="kind" className="input" defaultValue={kind ?? ""}><option value="">All projects</option><option value="practical">Practical projects</option><option value="capstone">Capstones</option></select></div>
        <div className="field"><label htmlFor="f-p">Project</label>
          <select id="f-p" name="project" className="input" defaultValue={project ?? ""}><option value="">Any</option>{(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select></div>
        <button className="btn btn--ghost" type="submit">Filter</button>
      </form>
      {items.length ? (
        <div className="table-wrap" tabIndex={0}>
          <table className="data">
            <caption className="sr-only">Submissions</caption>
            <thead><tr><th scope="col">Learner</th><th scope="col">Project</th><th scope="col">#</th><th scope="col">Status</th><th scope="col">Submitted</th><th scope="col">Reviewed</th><th scope="col">Score</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td>{i.learnerName}</td>
                  <td>{i.projectTitle}{i.kind === "capstone" && <span className="block text-xs text-muted">capstone</span>}</td>
                  <td className="font-code">{i.submissionNumber}</td>
                  <td><ProjectStatusBadge state={i.status === "draft" || i.status === "withdrawn" ? "draft" : i.status} />{i.reviewStartedByMe && i.status === "under_review" && <span className="ml-1 text-xs text-subtle">(you)</span>}</td>
                  <td className="whitespace-nowrap text-sm">{fmt(i.submittedAt)}</td>
                  <td className="whitespace-nowrap text-sm">{fmt(i.reviewedAt)}</td>
                  <td className="font-code">{i.scorePercent != null ? `${i.scorePercent}%` : "—"}</td>
                  <td><Link className="btn btn--ghost btn--sm" href={`/admin/reviews/${i.id}`}>Open<span className="sr-only"> submission {i.submissionNumber} by {i.learnerName}</span></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title={status || kind || project ? "No submissions match these filters" : "No submissions awaiting review"} description="New submissions appear here as soon as learners submit." />
      )}
      <Pagination page={page} pageSize={PAGE} total={total} basePath="/admin/reviews" params={{ status, kind, project }} />
    </>
  );
}
