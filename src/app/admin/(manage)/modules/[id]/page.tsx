import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Crumbs } from "@/components/admin/crumbs";
import { ModuleForm } from "@/components/admin/curriculum-forms";
import { ReorderList } from "@/components/admin/reorder-list";
import { StatusControls } from "@/components/admin/status-controls";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { getModule } from "@/server/admin/curriculum";

export const metadata: Metadata = { title: "Module" };

export default async function AdminModulePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getModule(id).catch(() => null);
  if (!data) notFound();
  const { module: mod, lessons, courses } = data;
  const supabase = await createClient();
  const problems = ((await supabase.rpc("entity_publish_problems", { p_type: "module", p_id: id })).data as string[] | null) ?? [];
  const lessonIds = lessons.map((l) => l.id);
  const learners = lessonIds.length ? (await supabase.from("lesson_progress").select("user_id", { count: "exact", head: true }).in("lesson_id", lessonIds)).count ?? 0 : 0;
  const course = courses.find((c) => c.id === mod.course_id);
  return (
    <>
      <Crumbs items={[{ href: "/admin/courses", label: "Courses" }, ...(course ? [{ href: `/admin/courses/${course.id}`, label: course.title }] : []), { label: mod.title }]} />
      <PageHeader title={mod.title} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid content-start gap-6">
          <section className="card" aria-labelledby="details"><h2 id="details" className="mb-4 text-xl">Details</h2>
            <ModuleForm mod={mod} courses={courses.map((c) => ({ value: c.id, label: c.title }))} /></section>
          <section className="card grid gap-3" aria-labelledby="ls">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="ls" className="text-xl">Lessons (in order)</h2>
              <Link className="btn btn--ghost btn--sm" href={`/admin/lessons/new?module=${mod.id}`}>Add lesson</Link>
            </div>
            <ReorderList table="lessons" caption="Lessons in this module" empty="No lessons yet."
              items={lessons.map((l) => ({ id: l.id, label: l.title, href: `/admin/lessons/${l.id}`, status: l.status, meta: `${l.completion_type}${l.is_required ? "" : " · optional"}` }))} />
          </section>
        </div>
        <StatusControls entity="module" id={mod.id} status={mod.status} label={mod.title} problems={problems} historyCount={learners}
          dependants={[`${lessons.length} lesson${lessons.length === 1 ? "" : "s"}`, `${learners} lesson progress record${learners === 1 ? "" : "s"}`]} />
      </div>
    </>
  );
}
