import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { ProjectStatusBadge } from "@/components/projects/project-status-badge";
import { ReviewForm } from "@/components/projects/review-form";
import { StartReviewForm } from "@/components/projects/start-review-form";
import { SubmissionVersion, submissionFileHref } from "@/components/projects/submission-history";
import { Callout } from "@/components/ui/callout";
import { formatBytes } from "@/lib/projects/files";
import { assertReviewer } from "@/server/auth/session";
import { getReviewDetail } from "@/server/projects/review";

export const metadata: Metadata = { title: "Review submission" };

type Props = { params: Promise<{ submissionId: string }>; searchParams: Promise<{ saved?: string }> };

export default async function ReviewSubmissionPage({ params, searchParams }: Props) {
  const viewer = await assertReviewer();
  const [{ submissionId }, { saved }] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(submissionId).success) notFound();
  const d = await getReviewDetail(submissionId);
  if (!d) notFound();
  const s = d.submission;
  const own = s.userId === viewer.id;
  const reviewed = s.status === "passed" || s.status === "changes_requested" || s.status === "not_passed";

  return (
    <div className="grid gap-8">
      <div>
        <Link className="link text-sm" href="/admin/reviews">← All reviews</Link>
        <h1 className="mt-3 mb-2 text-[clamp(1.6rem,1.2rem+1.6vw,2.2rem)]">{d.project.title}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <ProjectStatusBadge state={s.status === "draft" || s.status === "withdrawn" ? "draft" : s.status} />
          <span className="tag">Submission #{s.submissionNumber}</span>
          <span className="tag">{d.learnerName}{viewer.isAdmin && d.learnerEmail ? ` · ${d.learnerEmail}` : ""}</span>
          <span className="tag">Pass mark {d.project.passMark}%</span>
          {s.datasetVersion && <span className="tag">Dataset {s.datasetVersion}</span>}
        </div>
      </div>

      {saved && reviewed && <Callout variant="success" title="Review saved." role="status">The learner can now see the outcome and feedback.</Callout>}
      {own && <Callout variant="error" title="This is your own submission." role="status">Reviewers can’t review their own work. Ask another reviewer.</Callout>}

      <section aria-labelledby="files-heading" className="card grid gap-3">
        <h2 id="files-heading" className="m-0 text-lg">Files</h2>
        {s.files.length ? (
          <ul className="m-0 grid list-none gap-2 p-0">
            {s.files.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="min-w-0 break-all"><b>{f.name}</b> <span className="text-subtle">· {d.deliverables.get(f.deliverableId) ?? "File"} · {formatBytes(f.sizeBytes ?? f.declaredSize)} · not virus-scanned</span></span>
                <a className="btn btn--ghost btn--sm" href={submissionFileHref(f.id)}>Download<span className="sr-only"> {f.name}</span></a>
              </li>
            ))}
          </ul>
        ) : <p className="m-0 text-muted">No files.</p>}
        <p className="m-0 text-xs text-subtle">Files are learner uploads and aren’t malware-scanned. Open them in a protected environment (for example Excel Protected View).</p>
      </section>

      {[...d.textPreviews.entries()].map(([fileId, preview]) => {
        const f = s.files.find((x) => x.id === fileId);
        return (
          <section key={fileId} aria-label={`Preview of ${f?.name ?? "SQL file"}`} className="card grid gap-3">
            <h2 className="m-0 text-lg">SQL preview: <span className="break-all font-code text-base">{f?.name}</span></h2>
            <p className="m-0 text-xs text-subtle">Shown as plain text. The platform never runs uploaded SQL.</p>
            {"error" in preview ? (
              <p className="m-0 text-sm" style={{ color: "var(--error)" }}>{preview.error}</p>
            ) : (
              <>
                <pre className="code m-0 max-h-[32rem] overflow-auto whitespace-pre p-4 font-code text-xs" tabIndex={0}>{preview.text}</pre>
                {preview.truncated && <p className="m-0 text-xs text-subtle">Preview truncated. Download the file to see all of it.</p>}
              </>
            )}
          </section>
        );
      })}

      <section aria-labelledby="answers-heading" className="card grid gap-4">
        <h2 id="answers-heading" className="m-0 text-lg">Written answers</h2>
        <div>
          <h3 className="m-0 text-sm">Insight summary</h3>
          <p className="mt-1 mb-0 whitespace-pre-line text-sm">{s.insightSummary ?? <span className="text-muted">None provided.</span>}</p>
        </div>
        {(s.recommendations || d.criticalRequirements.length > 0) && (
          <div>
            <h3 className="m-0 text-sm">Recommendations</h3>
            <p className="mt-1 mb-0 whitespace-pre-line text-sm">{s.recommendations ?? <span className="text-muted">None provided.</span>}</p>
          </div>
        )}
        <div>
          <h3 className="m-0 text-sm">Notes for the reviewer</h3>
          <p className="mt-1 mb-0 whitespace-pre-line text-sm">{s.notes ?? <span className="text-muted">None.</span>}</p>
        </div>
        {s.declarationAcceptedAt && <p className="m-0 text-xs text-subtle">The learner confirmed the declaration when submitting.</p>}
      </section>

      {d.guide && (
        <details className="card p-4">
          <summary className="cursor-pointer font-medium">Reviewer guide (reviewers only)</summary>
          <pre className="mt-4 whitespace-pre-wrap font-body text-sm text-muted">{d.guide}</pre>
        </details>
      )}

      {d.previous.length > 0 && (
        <section aria-labelledby="previous-heading" className="grid gap-3">
          <h2 id="previous-heading" className="m-0 text-lg">Earlier submissions by this learner</h2>
          {d.previous.map((p) => <SubmissionVersion key={p.id} s={p} />)}
        </section>
      )}

      <section aria-labelledby="review-heading" className="grid gap-4">
        <h2 id="review-heading" className="m-0 text-xl">Review</h2>
        {reviewed ? (
          <SubmissionVersion s={s} open />
        ) : own ? null : s.status === "submitted" ? (
          <>
            <p className="m-0 text-muted">Start the review to mark it as under review (the learner sees this), then score it.</p>
            <StartReviewForm submissionId={s.id} />
          </>
        ) : (
          <>
            {s.reviewStartedBy && s.reviewStartedBy !== viewer.id && (
              <Callout variant="hint" title="Another reviewer started this review." role="status">If you both save, only the first review counts; the second is rejected.</Callout>
            )}
            <ReviewForm submissionId={s.id} expectedUpdatedAt={s.updatedAt} rubric={d.rubric} passMark={d.project.passMark} criticalRequirements={d.criticalRequirements} />
          </>
        )}
      </section>
    </div>
  );
}
