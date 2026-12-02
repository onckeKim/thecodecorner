import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Crumbs } from "@/components/admin/crumbs";
import { PathForm } from "@/components/admin/curriculum-forms";
import { ReorderList } from "@/components/admin/reorder-list";
import { StatusControls } from "@/components/admin/status-controls";
import { PageHeader } from "@/components/ui/page-header";
import { getPath } from "@/server/admin/curriculum";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Learning path" };

export default async function AdminPathPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getPath(id).catch(() => null);
  if (!data) notFound();
  const { path, courses, enrolments, certificates } = data;
  const supabase = await createClient();
  const projects = (await supabase.from("projects").select("id, title, kind, status, course_id").eq("path_id", id).order("sort_order")).data ?? [];
  const history = enrolments + certificates;
  return (
    <>
      <Crumbs items={[{ href: "/admin/paths", label: "Learning paths" }, { label: path.title }]} />
      <PageHeader title={path.title} description={`${enrolments} enrolment${enrolments === 1 ? "" : "s"} · ${certificates} certificate${certificates === 1 ? "" : "s"}`}
        actions={path.status === "published" ? <Link className="btn btn--ghost" href={`/paths/${path.slug}`}>View as learner</Link> : null} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid content-start gap-6">
          <section className="card" aria-labelledby="details"><h2 id="details" className="mb-4 text-xl">Details</h2><PathForm path={path} /></section>
          <section className="card grid gap-3" aria-labelledby="structure">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="structure" className="text-xl">Courses (in order)</h2>
              <Link className="btn btn--ghost btn--sm" href={`/admin/courses/new?path=${path.id}`}>Add course</Link>
            </div>
            <ReorderList table="courses" caption="Courses in this path" empty="No courses yet."
              items={courses.map((c) => ({ id: c.id, label: c.title, href: `/admin/courses/${c.id}`, status: c.status }))} />
            {projects.length > 0 && (
              <div className="text-sm">
                <p className="mb-1 text-muted">Projects in this path (attached to project lessons):</p>
                <ul className="m-0 list-disc pl-5">{projects.map((p) => <li key={p.id}><Link className="link" href={`/admin/projects/${p.id}`}>{p.title}</Link> <span className="text-muted">({p.kind}, {p.status})</span></li>)}</ul>
              </div>
            )}
          </section>
        </div>
        <StatusControls entity="path" id={path.id} status={path.status} label={path.title} historyCount={history}
          dependants={[`${courses.length} course${courses.length === 1 ? "" : "s"}`, `${enrolments} learner enrolment${enrolments === 1 ? "" : "s"}`]} />
      </div>
    </>
  );
}
