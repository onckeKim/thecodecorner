import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ConfirmAction } from "@/components/admin/confirm-action";
import { Crumbs } from "@/components/admin/crumbs";
import { StatusBadge } from "@/components/admin/status-badge";
import { PageHeader } from "@/components/ui/page-header";
import { ProgressBar } from "@/components/ui/progress-bar";
import { formatDate } from "@/lib/utils";
import { getLearnerRecord } from "@/server/admin/learners";
import { ExportLearnerData } from "@/components/admin/export-learner-data";
import { adjustXpAction, correctProgressAction, setAchievementAction, setEnrolmentAction, setRoleAction } from "@/server/admin/learner-actions";
import { requireViewer } from "@/server/auth/session";

export const metadata: Metadata = { title: "Learner" };

const R = { label: "Reason (recorded in the audit log)", minLength: 10 };

export default async function AdminLearnerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [rec, viewer] = await Promise.all([getLearnerRecord(id).catch(() => null), requireViewer()]);
  if (!rec) notFound();
  const activeCert = rec.certificates.some((c) => c.status === "active");
  return (
    <>
      <Crumbs items={[{ href: "/admin/learners", label: "Learners" }, { label: rec.name }]} />
      <PageHeader title={rec.name} description={`${rec.profile.email ?? "No email"} · joined ${formatDate(rec.profile.created_at)} · ${rec.profile.onboarding_completed ? "onboarded" : "onboarding not finished"}`} />
      <p className="mb-6 text-sm text-muted">Curriculum completion, assessment scores, project review scores and gamification level are separate records below. None of them is a measure of professional ability.</p>
      <div className="grid gap-6">
        <section className="card grid gap-2" aria-labelledby="profile"><h2 id="profile" className="text-xl">Profile</h2>
          <p className="text-sm">Learning goal: <b>{rec.goal ?? "not set"}</b> · Weekly preference: <b>{rec.weekly ?? "not set"}</b> · Time zone: {rec.profile.timezone}</p>
          <p className="text-sm">Learner id: <span className="font-code">{rec.profile.id}</span></p>
          <div className="flex flex-wrap items-center gap-2 text-sm">Roles: {rec.roles.length ? rec.roles.map((r) => <span key={r} className="level level--medium">{r}</span>) : "learner"}</div>
          <div className="flex flex-wrap gap-2">
            {(["reviewer", "admin"] as const).map((role) => {
              const has = rec.roles.includes(role);
              const self = viewer.id === rec.profile.id && role === "admin";
              return (
                <ConfirmAction key={role} action={setRoleAction} values={{ user_id: rec.profile.id, role, grant: has ? "false" : "true" }} reason={R} tone={has ? "danger" : "primary"} disabled={self && has}
                  label={has ? `Remove ${role} role` : `Make ${role}`} title={has ? `Remove the ${role} role from ${rec.name}?` : `Give ${rec.name} the ${role} role?`}
                  consequence={role === "admin"
                    ? (has ? "They lose access to all administration immediately." : "Administrators can change curriculum, learner records, XP, certificates and roles. Grant this only to trusted staff.")
                    : (has ? "They lose access to the review queue." : "Reviewers can see submitted projects (with learner names) and record review decisions. Nothing else.")} />
              );
            })}
          </div>
          <ExportLearnerData userId={rec.profile.id} />
        </section>

        <section className="card grid gap-3" aria-labelledby="enrol"><h2 id="enrol" className="text-xl">Enrolments</h2>
          {rec.enrolments.length ? (
            <ul className="m-0 grid list-none gap-2 p-0">
              {rec.enrolments.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span><b>{e.title}</b> <StatusBadge status={e.status} /> <span className="text-muted">enrolled {formatDate(e.enrolled_at)}{e.completed_at ? ` · completed ${formatDate(e.completed_at)}` : ""}</span></span>
                  {e.status !== "completed" && (
                    <ConfirmAction action={setEnrolmentAction} values={{ user_id: rec.profile.id, path_id: e.path_id, status: e.status === "active" ? "withdrawn" : "active" }} reason={R}
                      tone={e.status === "active" ? "danger" : "primary"} label={e.status === "active" ? "Withdraw" : "Reactivate"}
                      title={e.status === "active" ? `Withdraw ${rec.name} from ${e.title}?` : `Reactivate ${rec.name}'s ${e.title} enrolment?`}
                      consequence={e.status === "active" ? "The path disappears from their dashboard. Their progress, XP and history are all kept and return if reactivated." : "The path returns to their dashboard with all their earlier progress."} />
                  )}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">Not enrolled.</p>}
          {rec.availablePaths.length > 0 && (
            <ConfirmAction action={setEnrolmentAction} values={{ user_id: rec.profile.id, status: "active" }} reason={R} label="Enrol in a path" title={`Enrol ${rec.name} in a learning path`}
              consequence="The learner is enrolled straight away. Duplicate enrolments are refused."
              extra={<div className="field"><label htmlFor="enrol-path">Learning path</label><select id="enrol-path" name="path_id" className="input">{rec.availablePaths.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select></div>} />
          )}
        </section>

        <section className="card grid gap-3" aria-labelledby="prog"><h2 id="prog" className="text-xl">Curriculum progress</h2>
          <p className="text-xs text-muted">Corrections are for errors only (e.g. a duplicate or mistaken completion). Assessment, SQL challenge and project lessons can only be completed by passing them.</p>
          {rec.lessonsByCourse.map(({ course, progress, lessons }) => (
            <details key={course.id} className="rounded-[var(--radius-sm)] border border-line p-3">
              <summary className="cursor-pointer"><span className="font-semibold">{course.title}</span> <span className="text-sm text-muted">· {progress ? `${progress.completed_lessons}/${progress.total_lessons} required lessons (${Math.round(Number(progress.percent_complete))}%) · ${progress.status}` : "not started"}</span></summary>
              {progress && <ProgressBar className="mt-3" value={Number(progress.percent_complete)} label="Course completion" />}
              <ul className="mt-3 grid list-none gap-1 p-0">
                {lessons.map((l) => {
                  const done = l.progress?.status === "completed";
                  return (
                    <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-1 text-sm last:border-0">
                      <span>{done ? "✓" : "○"} {l.title} <span className="text-xs text-muted">({l.completion_type}{l.is_required ? "" : ", optional"}{done && l.progress?.completed_at ? `, completed ${formatDate(l.progress.completed_at)}` : ""})</span></span>
                      {done ? (
                        <ConfirmAction action={correctProgressAction} values={{ user_id: rec.profile.id, lesson_id: l.id, correction: "reset" }} reason={R} tone="danger" label="Reset"
                          title={`Reset “${l.title}” for ${rec.name}?`}
                          consequence={<>The lesson becomes incomplete and course progress is recalculated. If the path was complete it is reopened.{activeCert ? " The learner's active certificate is not revoked automatically; review it separately." : ""} XP already awarded stays (adjust it separately if needed); completing again later never awards it twice.</>} />
                      ) : l.completion_type === "manual" ? (
                        <ConfirmAction action={correctProgressAction} values={{ user_id: rec.profile.id, lesson_id: l.id, correction: "complete" }} reason={R} label="Mark complete"
                          title={`Mark “${l.title}” complete for ${rec.name}?`}
                          consequence="The lesson is recorded as completed now, course and path progress are recalculated, and the usual XP and achievements follow (once)." />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </details>
          ))}
          {!rec.lessonsByCourse.length && <p className="text-sm text-muted">No enrolled path.</p>}
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="card grid gap-2" aria-labelledby="assess"><h2 id="assess" className="text-xl">Assessment results</h2>
            {rec.assessmentSummary.length ? (
              <ul className="m-0 grid list-none gap-1 p-0 text-sm">{rec.assessmentSummary.map((a) => <li key={a.title}><b>{a.title}</b>: best {a.best}% over {a.attempts} attempt{a.attempts === 1 ? "" : "s"} · {a.passed ? "passed" : "not passed yet"}</li>)}</ul>
            ) : <p className="text-sm text-muted">No submitted attempts.</p>}
          </section>
          <section className="card grid gap-2" aria-labelledby="sql"><h2 id="sql" className="text-xl">SQL challenges passed ({rec.passedChallenges.length})</h2>
            {rec.passedChallenges.length ? <p className="text-sm">{rec.passedChallenges.join(", ")}</p> : <p className="text-sm text-muted">None yet.</p>}
          </section>
        </div>

        <section className="card grid gap-2" aria-labelledby="subs"><h2 id="subs" className="text-xl">Project submissions (review scores)</h2>
          {rec.submissions.length ? (
            <ul className="m-0 grid list-none gap-1 p-0 text-sm">{rec.submissions.map((s) => (
              <li key={s.id}><Link className="link" href={`/admin/reviews/${s.id}`}>{s.title} #{s.submission_number}</Link> {s.kind === "capstone" && <span className="text-xs text-muted">(capstone)</span>} <StatusBadge status={s.status} /> {s.score_percent != null && <span>· {Number(s.score_percent)}%</span>} <span className="text-muted">· submitted {formatDate(s.submitted_at)}</span></li>
            ))}</ul>
          ) : <p className="text-sm text-muted">No submissions.</p>}
        </section>

        <section className="card grid gap-3" aria-labelledby="xp"><h2 id="xp" className="text-xl">XP and level (gamification)</h2>
          <p className="text-sm"><b>{rec.xp.total} XP</b> · Level {rec.xp.level.level} {rec.xp.level.title} · Streak {rec.streak?.current_streak ?? 0} (longest {rec.streak?.longest_streak ?? 0})</p>
          <ConfirmAction action={adjustXpAction} values={{ user_id: rec.profile.id, request_id: crypto.randomUUID() }} reason={R} label="Adjust XP" title={`Adjust ${rec.name}'s XP`}
            consequence="Adds a new adjustment transaction (positive or negative). Earlier transactions are never edited."
            extra={<>
              <div className="field"><label htmlFor="xp-amt">Amount (use a minus sign to remove XP)</label><input id="xp-amt" name="amount" type="number" step="1" className="input" required /></div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm_large" className="h-4 w-4" /> I confirm this adjustment (required for 500 XP or more)</label>
            </>} />
          <div className="table-wrap" tabIndex={0}>
            <table className="data"><caption className="sr-only">Recent XP transactions</caption>
              <thead><tr><th scope="col">When</th><th scope="col">What</th><th scope="col">XP</th></tr></thead>
              <tbody>{rec.xp.recent.map((t) => <tr key={t.id}><td className="whitespace-nowrap">{formatDate(t.awarded_at)}</td><td>{t.description}{t.transaction_type === "adjustment" && <span className="block text-xs text-muted">adjustment</span>}</td><td className="font-code">{t.amount > 0 ? "+" : ""}{t.amount}</td></tr>)}</tbody>
            </table>
          </div>
        </section>

        <section className="card grid gap-2" aria-labelledby="ach"><h2 id="ach" className="text-xl">Achievements</h2>
          <ul className="m-0 grid list-none gap-1 p-0 text-sm">
            {rec.achievements.filter((a) => a.status !== "archived" || a.award).map((a) => {
              const held = !!a.award && !a.award.revoked_at;
              return (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-1 last:border-0">
                  <span>{held ? "★" : "☆"} {a.title} <span className="text-xs text-muted">{held ? `earned ${formatDate(a.award!.awarded_at)}${a.award!.awarded_by ? " (awarded by an admin)" : ""}` : a.award?.revoked_at ? `revoked ${formatDate(a.award.revoked_at)}` : "not earned"}</span></span>
                  <ConfirmAction action={setAchievementAction} values={{ user_id: rec.profile.id, achievement_id: a.id, op: held ? "revoke" : "award" }} reason={R} tone={held ? "danger" : "primary"}
                    label={held ? "Revoke" : "Award"} title={held ? `Revoke “${a.title}”?` : `Award “${a.title}” manually?`}
                    consequence={held ? "The badge is hidden from the learner. The award stays on record with your reason and won't be re-awarded automatically." : "Use only to correct an error: badges are normally awarded automatically from completion records."} />
                </li>
              );
            })}
          </ul>
        </section>

        <section className="card grid gap-2" aria-labelledby="certs"><h2 id="certs" className="text-xl">Certificates</h2>
          {rec.certificates.length ? (
            <ul className="m-0 grid list-none gap-1 p-0 text-sm">{rec.certificates.map((c) => <li key={c.id}><Link className="link" href={`/admin/certificates/${c.id}`}>{c.certificate_number}</Link> · {c.path_title} <StatusBadge status={c.status} /> <span className="text-muted">issued {formatDate(c.issued_at)}</span></li>)}</ul>
          ) : <p className="text-sm text-muted">No certificates.</p>}
        </section>
        <p className="text-sm"><Link className="link" href={`/admin/audit?entity=${rec.profile.id}`}>Administrative history for this learner</Link></p>
      </div>
    </>
  );
}
