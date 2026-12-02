import type { Metadata } from "next";

import { PageHeader } from "@/components/ui/page-header";
import { formatDate } from "@/lib/utils";
import { getAdminReport, rate } from "@/server/admin/reports";

export const metadata: Metadata = { title: "Reports" };

const pct = (v: number | null) => (v === null ? "—" : `${v}%`);

/** Operational reporting with explicit definitions. Staff accounts (admin/reviewer) are excluded from learner figures. */
export default async function ReportsPage() {
  const r = await getAdminReport();
  const exp = (kind: string, label: string) => <a className="btn btn--ghost btn--sm" href={`/admin/exports/${kind}`}>{label}</a>;
  return (
    <>
      <PageHeader eyebrow="Operations" title="Reports" description={`Generated ${formatDate(r.generated_at)}. Learners = registered accounts without an admin or reviewer role.`} />
      <section className="card mb-6 grid gap-3" aria-labelledby="exp"><h2 id="exp" className="text-xl">CSV exports</h2>
        <p className="text-sm text-muted">Admin-only downloads. They contain no passwords, answer keys or storage details; learner emails are included only in the enrolment export. Each export is recorded in the audit log.</p>
        <div className="flex flex-wrap gap-2">{exp("enrolments", "Learner enrolments")}{exp("progress", "Progress summary")}{exp("assessments", "Assessment results summary")}{exp("submissions", "Project submissions")}{exp("certificates", "Certificate register")}</div>
      </section>
      <section className="card mb-6 grid gap-2" aria-labelledby="learners"><h2 id="learners" className="text-xl">Learners</h2>
        <ul className="m-0 grid list-none gap-1 p-0 text-sm">
          <li>Registered learners: <b>{r.learners.total}</b> (onboarded: {r.learners.onboarded})</li>
          <li>Enrolments: <b>{r.learners.active_enrolments}</b> active · <b>{r.learners.completed_enrolments}</b> completed (path finished) · {r.learners.withdrawn_enrolments} withdrawn</li>
        </ul>
      </section>
      {r.paths.map((p) => (
        <section key={p.id} className="card mb-6 grid gap-2" aria-labelledby={`p-${p.id}`}><h2 id={`p-${p.id}`} className="text-xl">{p.title}: learners by current course</h2>
          <p className="text-xs text-muted">Current course = the first published course in path order that the learner hasn&rsquo;t completed (active enrolments only).</p>
          <ul className="m-0 grid list-none gap-1 p-0 text-sm">
            {p.stages.map((s) => <li key={s.course}>{s.course}: <b>{s.learners}</b></li>)}
            <li>Path completed: <b>{p.completed}</b></li>
          </ul>
        </section>
      ))}
      <section className="card mb-6 grid gap-2" aria-labelledby="as"><h2 id="as" className="text-xl">Assessments</h2>
        <p className="text-xs text-muted">Learner pass rate = learners with at least one passed attempt ÷ learners with at least one submitted attempt. Attempt pass rate = passed attempts ÷ submitted attempts.</p>
        <div className="table-wrap" tabIndex={0}><table className="data"><caption className="sr-only">Assessment results</caption>
          <thead><tr><th scope="col">Assessment</th><th scope="col">Submitted attempts</th><th scope="col">Passed attempts</th><th scope="col">Attempt pass rate</th><th scope="col">Learners attempted</th><th scope="col">Learners passed</th><th scope="col">Learner pass rate</th></tr></thead>
          <tbody>{r.assessments.map((a) => <tr key={a.id}><td className="font-body">{a.title}{!a.required && <span className="block text-xs text-muted">optional</span>}</td><td>{a.attempts}</td><td>{a.passed_attempts}</td><td>{pct(rate(a.passed_attempts, a.attempts))}</td><td>{a.learners_attempted}</td><td>{a.learners_passed}</td><td>{pct(rate(a.learners_passed, a.learners_attempted))}</td></tr>)}</tbody>
        </table></div>
      </section>
      <section className="card mb-6 grid gap-2" aria-labelledby="pr"><h2 id="pr" className="text-xl">Projects</h2>
        <p className="text-xs text-muted">Counts each learner&rsquo;s latest submitted version of each project (drafts excluded).</p>
        <div className="table-wrap" tabIndex={0}><table className="data"><caption className="sr-only">Project outcomes</caption>
          <thead><tr><th scope="col">Project</th><th scope="col">Awaiting review</th><th scope="col">Changes requested</th><th scope="col">Not passed</th><th scope="col">Passed</th></tr></thead>
          <tbody>{r.projects.map((p) => <tr key={p.id}><td className="font-body">{p.title}{p.kind === "capstone" && <span className="block text-xs text-muted">capstone</span>}</td><td>{p.awaiting_review}</td><td>{p.changes_requested}</td><td>{p.not_passed}</td><td>{p.passed}</td></tr>)}</tbody>
        </table></div>
      </section>
      <section className="card grid gap-2" aria-labelledby="ce"><h2 id="ce" className="text-xl">Certificates</h2>
        <p className="text-sm">Active: <b>{r.certificates.active}</b> · Revoked: <b>{r.certificates.revoked}</b> · Replaced by a correction: <b>{r.certificates.superseded}</b></p>
      </section>
    </>
  );
}
