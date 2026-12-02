import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Crumbs } from "@/components/admin/crumbs";
import { CourseForm, PrerequisitesForm } from "@/components/admin/curriculum-forms";
import { ReorderList } from "@/components/admin/reorder-list";
import { StatusControls } from "@/components/admin/status-controls";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { getCourse } from "@/server/admin/curriculum";

export const metadata: Metadata = { title: "Course" };

export default async function AdminCoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getCourse(id).catch(() => null);
  if (!data) notFound();
  const { course, modules, siblings, requires, learners, paths } = data;
  const supabase = await createClient();
  const problems = ((await supabase.rpc("entity_publish_problems", { p_type: "course", p_id: id })).data as string[] | null) ?? [];
  const requiredBy = ((await supabase.from("course_prerequisites").select("course_id").eq("required_course_id", id)).data ?? []).map((r) => siblings.find((s) => s.id === r.course_id)?.title).filter(Boolean);
  const pathTitle = paths.find((p) => p.id === course.path_id)?.title ?? "Path";
  return (
    <>
      <Crumbs items={[{ href: "/admin/paths", label: "Learning paths" }, { href: `/admin/paths/${course.path_id}`, label: pathTitle }, { label: course.title }]} />
      <PageHeader title={course.title} description={`${learners} learner${learners === 1 ? "" : "s"} have progress in this course.`} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid content-start gap-6">
          <section className="card" aria-labelledby="details"><h2 id="details" className="mb-4 text-xl">Details</h2>
            <CourseForm course={course} paths={paths.map((p) => ({ value: p.id, label: p.title }))} /></section>
          <section className="card grid gap-3" aria-labelledby="mods">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="mods" className="text-xl">Modules (in order)</h2>
              <Link className="btn btn--ghost btn--sm" href={`/admin/modules/new?course=${course.id}`}>Add module</Link>
            </div>
            <ReorderList table="modules" caption="Modules in this course" empty="No modules yet."
              items={modules.map((m) => ({ id: m.id, label: m.title, href: `/admin/modules/${m.id}`, status: m.status }))} />
          </section>
          <section className="card grid gap-3" aria-labelledby="prereq">
            <h2 id="prereq" className="text-xl">Prerequisites</h2>
            <PrerequisitesForm courseId={course.id} siblings={siblings} requires={requires} />
            {requiredBy.length > 0 && <p className="text-xs text-muted">Required by: {requiredBy.join(", ")}.</p>}
          </section>
        </div>
        <StatusControls entity="course" id={course.id} status={course.status} label={course.title} problems={problems} historyCount={learners}
          dependants={[`${modules.length} module${modules.length === 1 ? "" : "s"}`, `${learners} learner${learners === 1 ? "" : "s"} with progress`, ...(requiredBy.length ? [`Required by ${requiredBy.join(", ")}`] : [])]} />
      </div>
    </>
  );
}
