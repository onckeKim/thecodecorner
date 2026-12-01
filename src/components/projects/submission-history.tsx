import { formatBytes } from "@/lib/projects/files";
import type { ProjectState } from "@/lib/projects/state";
import type { Submission } from "@/server/projects/service";

import { ProjectStatusBadge } from "./project-status-badge";

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-ZA", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

const REVIEW_STATES = ["submitted", "under_review", "changes_requested", "not_passed", "passed"] as const satisfies readonly ProjectState[];

export const submissionFileHref = (fileId: string) => `/downloads/submissions/${fileId}`;

function Feedback({ s }: { s: Submission }) {
  const reviewed = s.status === "passed" || s.status === "changes_requested" || s.status === "not_passed";
  if (!reviewed) return null;
  const blocks = [
    ["Overall feedback", s.feedback],
    ["Strengths", s.strengths],
    ["What to improve", s.improvements],
    ["Next steps", s.nextSteps],
  ].filter((b): b is [string, string] => !!b[1]);
  return (
    <div className="grid gap-4">
      {s.scorePercent != null && (
        <p className="m-0">
          Score: <b>{s.scorePercent}%</b> ({s.pointsAwarded} of {s.pointsAvailable} points)
        </p>
      )}
      {blocks.map(([title, text]) => (
        <div key={title}>
          <h5 className="m-0 text-sm">{title}</h5>
          <p className="mt-1 mb-0 whitespace-pre-line text-sm text-muted">{text}</p>
        </div>
      ))}
      {s.checks.length > 0 && (
        <div>
          <h5 className="m-0 text-sm">Critical requirements</h5>
          <ul className="mt-1 mb-0 grid list-none gap-1 p-0 text-sm">
            {s.checks.map((c) => (
              <li key={c.title}>
                <span aria-hidden="true" style={{ color: c.met ? "var(--success)" : "var(--error)" }}>{c.met ? "✓" : "✗"}</span>{" "}
                {c.title} <span className="text-subtle">({c.met ? "met" : "not met"})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {s.scores.length > 0 && (
        <div className="table-wrap">
          <table className="data">
            <caption className="sr-only">Score by rubric criterion</caption>
            <thead>
              <tr><th scope="col">Criterion</th><th scope="col">Score</th><th scope="col">Feedback</th></tr>
            </thead>
            <tbody>
              {s.scores.map((c) => (
                <tr key={c.title}>
                  <th scope="row" className="font-medium">{c.title}</th>
                  <td className="whitespace-nowrap font-code">{c.points} / {c.maxPoints}</td>
                  <td className="text-sm text-muted">{c.feedback ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** One submitted version: status, files, written answers and (once reviewed) feedback. */
export function SubmissionVersion({ s, open = false }: { s: Submission; open?: boolean }) {
  return (
    <details className="card p-4" open={open}>
      <summary className="flex cursor-pointer flex-wrap items-center gap-2">
        <b>Submission #{s.submissionNumber}</b>
        <ProjectStatusBadge state={REVIEW_STATES.find((x) => x === s.status) ?? "draft"} />
        <span className="text-xs text-subtle">Submitted {fmt(s.submittedAt)}{s.reviewedAt ? ` · reviewed ${fmt(s.reviewedAt)}` : ""}</span>
      </summary>
      <div className="mt-4 grid gap-4">
        {(s.status === "submitted" || s.status === "under_review") && (
          <p className="m-0 text-sm text-muted">
            {s.status === "submitted" ? "Waiting for a reviewer." : "A reviewer is looking at this submission."} You’ll see the outcome and feedback here once the review is complete.
          </p>
        )}
        <Feedback s={s} />
        {s.files.length > 0 && (
          <div>
            <h5 className="m-0 text-sm">Files</h5>
            <ul className="mt-1 mb-0 grid list-none gap-1 p-0 text-sm">
              {s.files.map((f) => (
                <li key={f.id}>
                  <a className="link break-all" href={submissionFileHref(f.id)}>{f.name}</a>{" "}
                  <span className="text-xs text-subtle">({formatBytes(f.sizeBytes ?? f.declaredSize)})</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {s.insightSummary && (
          <div>
            <h5 className="m-0 text-sm">Your insight summary</h5>
            <p className="mt-1 mb-0 whitespace-pre-line text-sm text-muted">{s.insightSummary}</p>
          </div>
        )}
        {s.recommendations && (
          <div>
            <h5 className="m-0 text-sm">Your recommendations</h5>
            <p className="mt-1 mb-0 whitespace-pre-line text-sm text-muted">{s.recommendations}</p>
          </div>
        )}
        {s.declarationAcceptedAt && <p className="m-0 text-xs text-subtle">Declaration confirmed {fmt(s.declarationAcceptedAt)}.</p>}
        {s.notes && (
          <div>
            <h5 className="m-0 text-sm">Your notes for the reviewer</h5>
            <p className="mt-1 mb-0 whitespace-pre-line text-sm text-muted">{s.notes}</p>
          </div>
        )}
      </div>
    </details>
  );
}

export function SubmissionHistory({ history }: { history: Submission[] }) {
  if (!history.length) return null;
  return (
    <section aria-labelledby="history-heading" className="grid gap-3">
      <h2 id="history-heading" className="m-0 text-xl">Submission history</h2>
      {history.map((s, i) => <SubmissionVersion key={s.id} s={s} open={i === 0} />)}
    </section>
  );
}
