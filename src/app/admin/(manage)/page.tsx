import type { Metadata } from "next";
import Link from "next/link";

import { PageHeader } from "@/components/ui/page-header";
import { formatDate } from "@/lib/utils";
import { getAdminReport, getCurriculumIssues } from "@/server/admin/reports";

export const metadata: Metadata = { title: "Dashboard" };

/** Operational dashboard: real figures from admin_report() and curriculum_issues(). */
export default async function AdminDashboardPage() {
  const [r, issues] = await Promise.all([getAdminReport(), getCurriculumIssues()]);
  const da = r.paths.find((p) => p.title === "Data Analyst") ?? r.paths[0];
  const changesRequested = r.projects.reduce((n, p) => n + p.changes_requested, 0);
  const practicalAwaiting = r.reviews.awaiting + r.reviews.in_review - r.reviews.capstones_awaiting;
  const metrics: { label: string; value: number; href?: string; note?: string }[] = [
    { label: "Learners", value: r.learners.total, href: "/admin/learners", note: "Accounts without a staff role" },
    { label: "Active enrolments", value: r.learners.active_enrolments, href: "/admin/learners?enrolment=active" },
    ...(da ? [{ label: `Active ${da.title} enrolments`, value: da.active }, { label: `${da.title} path completed`, value: da.completed }] : []),
    { label: "Submissions awaiting review", value: practicalAwaiting, href: "/admin/reviews" },
    { label: "Capstones awaiting review", value: r.reviews.capstones_awaiting, href: "/admin/reviews?kind=capstone" },
    { label: "Certificates issued (active)", value: r.certificates.active, href: "/admin/certificates" },
    { label: "Published courses", value: r.curriculum.courses?.published ?? 0, href: "/admin/courses" },
    { label: "Draft courses", value: r.curriculum.courses?.draft ?? 0, href: "/admin/courses?status=draft" },
  ];
  const attention: { text: string; href: string }[] = [];
  const plural = (n: number, s: string, p = `${s}s`) => `${n} ${n === 1 ? s : p}`;
  if (practicalAwaiting > 0) attention.push({ text: `${plural(practicalAwaiting, "practical project submission")} awaiting review${r.reviews.oldest_waiting ? ` (oldest submitted ${formatDate(r.reviews.oldest_waiting)})` : ""}`, href: "/admin/reviews" });
  if (r.reviews.capstones_awaiting > 0) attention.push({ text: `${plural(r.reviews.capstones_awaiting, "capstone")} awaiting review`, href: "/admin/reviews?kind=capstone" });
  if (changesRequested > 0) attention.push({ text: `${plural(changesRequested, "learner")} with changes requested on a project (waiting for a resubmission)`, href: "/admin/reviews?status=changes_requested" });
  const publishedIssues = issues.filter((i) => i.status === "published");
  if (publishedIssues.length) attention.push({ text: `${plural(publishedIssues.length, "configuration issue")} on published content`, href: "/admin/health" });
  const draftIssues = issues.length - publishedIssues.length;
  if (draftIssues) attention.push({ text: `${plural(draftIssues, "draft item")} with problems to fix before publishing`, href: "/admin/health" });
  if ((r.curriculum.lessons?.draft ?? 0) > 0) attention.push({ text: `${plural(r.curriculum.lessons!.draft, "draft lesson")}`, href: "/admin/lessons?status=draft" });
  if (r.rewards.failed_events > 0) attention.push({ text: `${plural(r.rewards.failed_events, "reward event")} failed to process (they retry automatically when the learner next visits)`, href: "/admin/xp" });

  return (
    <>
      <PageHeader eyebrow="Admin" title="Dashboard" description={`Live platform figures, generated ${formatDate(r.generated_at)}.`} />
      <section aria-labelledby="attention-heading" className="card mb-8 grid gap-3">
        <h2 id="attention-heading" className="text-xl">Needs attention</h2>
        {attention.length ? (
          <ul className="m-0 grid list-none gap-2 p-0">
            {attention.map((a) => (
              <li key={a.text} className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2 last:border-0">
                <span>{a.text}</span>
                <Link className="link text-sm" href={a.href}>Open<span className="sr-only">: {a.text}</span></Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Nothing needs attention right now: no submissions are waiting and the curriculum has no configuration issues.</p>
        )}
      </section>
      <section aria-label="Platform figures" className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        {metrics.map((m) => {
          const inner = (
            <>
              <b>{m.value}</b>
              <span>{m.label}</span>
              {m.note && <span className="mt-1 block text-[0.7rem] normal-case">{m.note}</span>}
            </>
          );
          return m.href ? <Link key={m.label} href={m.href} className="card card--hover stat">{inner}</Link> : <div key={m.label} className="card stat">{inner}</div>;
        })}
      </section>
      <p className="mt-6 text-sm text-muted">Definitions and breakdowns are on the <Link className="link" href="/admin/reports">Reports</Link> page.</p>
    </>
  );
}
