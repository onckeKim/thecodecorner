import type { Metadata } from "next";
import Link from "next/link";

import { ProjectStatusBadge } from "@/components/projects/project-status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { assertAdmin } from "@/server/auth/session";
import { getReviewQueue, type QueueItem } from "@/server/projects/review";

export const metadata: Metadata = { title: "Project reviews" };

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");

function Table({ items, caption, showReviewed }: { items: QueueItem[]; caption: string; showReviewed?: boolean }) {
  return (
    <div className="table-wrap">
      <table className="data">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Learner</th><th scope="col">Project</th><th scope="col">#</th><th scope="col">Status</th>
            <th scope="col">Submitted</th>{showReviewed && <><th scope="col">Reviewed</th><th scope="col">Score</th></>}<th scope="col"><span className="sr-only">Open</span></th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id}>
              <td>{i.learnerName}</td>
              <td>{i.projectTitle}</td>
              <td className="font-code">{i.submissionNumber}</td>
              <td><ProjectStatusBadge state={i.status === "draft" || i.status === "withdrawn" ? "draft" : i.status} />{i.reviewStartedByMe && i.status === "under_review" && <span className="ml-1 text-xs text-subtle">(you)</span>}</td>
              <td className="whitespace-nowrap text-sm">{fmt(i.submittedAt)}</td>
              {showReviewed && <><td className="whitespace-nowrap text-sm">{fmt(i.reviewedAt)}</td><td className="font-code">{i.scorePercent != null ? `${i.scorePercent}%` : "—"}</td></>}
              <td><Link className="btn btn--ghost btn--sm" href={`/admin/reviews/${i.id}`}>Open<span className="sr-only"> submission {i.submissionNumber} by {i.learnerName}</span></Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function ReviewQueuePage() {
  const viewer = await assertAdmin();
  const { waiting, recent } = await getReviewQueue(viewer.id);
  return (
    <>
      <PageHeader eyebrow="Admin" title="Project reviews" description="Submitted projects waiting for review, oldest first. Open one to download the files and score it against the rubric." />
      <section aria-labelledby="waiting-heading" className="mb-10 grid gap-3">
        <h2 id="waiting-heading" className="m-0 text-xl">Waiting for review ({waiting.length})</h2>
        {waiting.length ? <Table items={waiting} caption="Submissions waiting for review" /> : <EmptyState title="Nothing to review" description="New submissions will appear here." />}
      </section>
      {recent.length > 0 && (
        <section aria-labelledby="recent-heading" className="grid gap-3">
          <h2 id="recent-heading" className="m-0 text-xl">Recently reviewed</h2>
          <Table items={recent} caption="Recently reviewed submissions" showReviewed />
        </section>
      )}
    </>
  );
}
