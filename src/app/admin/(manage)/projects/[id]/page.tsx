import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { BlockEditor } from "@/components/admin/block-editor";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { Crumbs } from "@/components/admin/crumbs";
import { ProjectChildForm, ProjectForm, ReviewGuideForm } from "@/components/admin/project-forms";
import { ReorderList } from "@/components/admin/reorder-list";
import { StatusControls } from "@/components/admin/status-controls";
import { PageHeader } from "@/components/ui/page-header";
import { lessonOptions, listPaths } from "@/server/admin/curriculum";
import { deleteProjectChildAction } from "@/server/admin/project-actions";
import { getProjectAdmin } from "@/server/admin/projects";

export const metadata: Metadata = { title: "Project" };

type Kind = "requirement" | "deliverable" | "criterion" | "critical";
const TABLE = { requirement: "project_requirements", deliverable: "project_deliverables", criterion: "project_rubric_criteria", critical: "project_critical_requirements" } as const;

export default async function AdminProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getProjectAdmin(id).catch(() => null);
  if (!data) notFound();
  const { project: p, requirements, deliverables, criteria, critical, guide, submissions, problems } = data;
  const [paths, lessons] = await Promise.all([listPaths(), lessonOptions({ completionType: "project" })]);
  const totalPoints = criteria.reduce((n, c) => n + c.max_points, 0);
  const critOpts = criteria.map((c) => ({ value: c.id, label: c.title }));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const section = (kind: Kind, title: string, rows: any[], label: (r: any) => string, intro: React.ReactNode) => (
    <section className="card grid gap-3" aria-labelledby={`sec-${kind}`}>
      <h2 id={`sec-${kind}`} className="text-xl">{title}</h2>
      {intro}
      <ReorderList table={TABLE[kind]} caption={title} empty="None yet." items={rows.map((r) => ({ id: r.id, label: label(r) }))} />
      {rows.map((r) => (
        <details key={r.id} className="rounded-[var(--radius-sm)] border border-line p-3">
          <summary className="cursor-pointer text-sm">Edit “{label(r).slice(0, 70)}”</summary>
          <div className="mt-3 grid gap-3">
            <ProjectChildForm kind={kind} projectId={p.id} row={r} criteria={critOpts} />
            <ConfirmAction action={deleteProjectChildAction} values={{ kind, id: r.id, project_id: p.id }} label="Remove" tone="danger" title={`Remove “${label(r).slice(0, 60)}”?`}
              consequence={<>It is removed from the project{p.status === "published" ? " immediately" : ""}. Past reviews keep their own record of scores and checks.{kind === "deliverable" ? " A deliverable with uploaded learner files can't be removed." : ""}</>} />
          </div>
        </details>
      ))}
      <details className="rounded-[var(--radius-sm)] border border-dashed border-line p-3"><summary className="cursor-pointer text-sm font-semibold">Add</summary>
        <div className="mt-3"><ProjectChildForm kind={kind} projectId={p.id} criteria={critOpts} /></div></details>
    </section>
  );

  return (
    <>
      <Crumbs items={[{ href: "/admin/projects", label: "Projects" }, { label: p.title }]} />
      <PageHeader title={p.title} description={`${p.kind === "capstone" ? "Capstone" : "Practical project"} · ${submissions} submission${submissions === 1 ? "" : "s"}`}
        actions={<Link className="btn btn--ghost" href={`/admin/reviews?project=${p.id}`}>Submissions</Link>} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 content-start gap-6">
          <section className="card" aria-labelledby="settings"><h2 id="settings" className="mb-4 text-xl">Settings</h2>
            <ProjectForm p={p} paths={paths.map((x) => ({ value: x.id, label: x.title }))} lessons={lessons} /></section>
          <section className="card grid gap-3" aria-labelledby="brief"><h2 id="brief" className="text-xl">Brief</h2>
            <BlockEditor target="project" id={p.id} updatedAt={p.updated_at} initial={p.brief} datasets={[]} /></section>
          {section("deliverable", "Deliverables", deliverables, (r) => `${r.title} (.${r.allowed_extensions.join(", .")}, ${Math.round(r.max_size_bytes / 1048576)} MB${r.is_required ? "" : ", optional"})`, <p className="text-xs text-muted">Files learners upload. Project resources (datasets, templates) are attached to the project lesson under Lessons → Resources.</p>)}
          {section("criterion", `Rubric (${totalPoints} points)`, criteria, (r) => `${r.title}: ${r.max_points} pts${r.min_points != null ? ` (min ${r.min_points})` : ""}`, <p className="text-xs text-muted">The score is awarded ÷ available points; a pass needs {p.pass_mark_percent}%{totalPoints !== 100 ? ` (the rubric totals ${totalPoints}, which is fine)` : ""}.</p>)}
          {section("critical", "Critical requirements", critical, (r) => r.title, <p className="text-xs text-muted">Each must be confirmed by the reviewer for a pass.{p.kind === "capstone" ? " A capstone needs at least one." : ""}</p>)}
          {section("requirement", "Requirements (shown to learners)", requirements, (r) => `${r.section}: ${r.title}${r.is_required ? "" : " (optional)"}`, null)}
          <section className="card" aria-labelledby="guide"><h2 id="guide" className="mb-3 text-xl">Reviewer guide</h2><ReviewGuideForm projectId={p.id} notes={guide?.notes} /></section>
        </div>
        <StatusControls entity="project" id={p.id} status={p.status} label={p.title} problems={problems} historyCount={submissions}
          dependants={[`${submissions} learner submission${submissions === 1 ? "" : "s"}`]} />
      </div>
    </>
  );
}
