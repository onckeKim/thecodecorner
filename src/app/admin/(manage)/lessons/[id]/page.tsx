import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { BlockEditor } from "@/components/admin/block-editor";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { Crumbs } from "@/components/admin/crumbs";
import { LessonForm } from "@/components/admin/curriculum-forms";
import { LinkResourceForm } from "@/components/admin/link-resource-form";
import { ReorderList } from "@/components/admin/reorder-list";
import { ResourceUpload } from "@/components/admin/resource-upload";
import { StatusBadge } from "@/components/admin/status-badge";
import { StatusControls } from "@/components/admin/status-controls";
import { PageHeader } from "@/components/ui/page-header";
import { formatBytes } from "@/lib/curriculum/labels";
import { getLesson, moduleOptions } from "@/server/admin/curriculum";
import { deleteResourceAction } from "@/server/admin/resource-actions";

export const metadata: Metadata = { title: "Lesson" };

export default async function AdminLessonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [data, modules] = await Promise.all([getLesson(id).catch(() => null), moduleOptions()]);
  if (!data) notFound();
  const { lesson, resources, assessments, challenges, projects, learners, problems, datasets } = data;
  const ct = lesson.completion_type;
  return (
    <>
      <Crumbs items={[{ href: "/admin/lessons", label: "Lessons" }, { href: `/admin/modules/${lesson.module_id}`, label: modules.find((m) => m.value === lesson.module_id)?.label ?? "Module" }, { label: lesson.title }]} />
      <PageHeader title={lesson.title} description={`${learners} learner${learners === 1 ? "" : "s"} have opened or completed this lesson.`}
        actions={<Link className="btn btn--ghost" href={`/admin/lessons/${lesson.id}/preview`}>Preview</Link>} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 content-start gap-6">
          <section className="card" aria-labelledby="details"><h2 id="details" className="mb-4 text-xl">Details</h2><LessonForm lesson={lesson} modules={modules} /></section>
          <section className="card grid gap-4" aria-labelledby="content"><h2 id="content" className="text-xl">Content</h2>
            <BlockEditor target="lesson" id={lesson.id} updatedAt={lesson.updated_at} initial={lesson.content} datasets={datasets.map((d) => ({ slug: d.slug, name: `${d.name} (v${d.version})` }))} />
          </section>
          <section className="card grid gap-3" aria-labelledby="activities"><h2 id="activities" className="text-xl">Attached activities</h2>
            <p className="text-sm text-muted">This lesson is completed by: <b className="text-ink">{ct}</b>.</p>
            <ul className="m-0 grid list-none gap-1 p-0 text-sm">
              {assessments.map((a) => <li key={a.id}>Assessment: <Link className="link" href={`/admin/assessments/${a.id}`}>{a.title}</Link> <StatusBadge status={a.status} /></li>)}
              {challenges.map((c) => <li key={c.id}>SQL challenge: <Link className="link" href={`/admin/sql-challenges/${c.id}`}>{c.title}</Link> <StatusBadge status={c.status} /></li>)}
              {projects.map((p) => <li key={p.id}>Project: <Link className="link" href={`/admin/projects/${p.id}`}>{p.title}</Link> <StatusBadge status={p.status} /></li>)}
              {!assessments.length && !challenges.length && !projects.length && <li className="text-muted">None.</li>}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Link className="btn btn--ghost btn--sm" href={`/admin/assessments/new?lesson=${lesson.id}`}>Add assessment</Link>
              <Link className="btn btn--ghost btn--sm" href={`/admin/sql-challenges/new?lesson=${lesson.id}`}>Add SQL challenge</Link>
              <Link className="btn btn--ghost btn--sm" href={`/admin/projects/new?lesson=${lesson.id}`}>Add project</Link>
            </div>
          </section>
          <section className="card grid gap-4" aria-labelledby="res"><h2 id="res" className="text-xl">Resources</h2>
            {resources.length > 0 && (
              <div className="table-wrap" tabIndex={0}>
                <table className="data">
                  <caption className="sr-only">Resources</caption>
                  <thead><tr><th scope="col">Title</th><th scope="col">Type</th><th scope="col">Size</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {resources.map((r) => (
                      <tr key={r.id}>
                        <td className="font-body">{r.title}</td>
                        <td>{r.resource_type === "link" ? "Link" : r.resource_format}</td>
                        <td>{r.file_size_bytes ? formatBytes(r.file_size_bytes) : "—"}</td>
                        <td><ConfirmAction action={deleteResourceAction} values={{ id: r.id }} label="Remove" tone="danger" title={`Remove “${r.title}”?`}
                          consequence={<>Learners {lesson.status === "published" ? "will immediately lose" : "won't get"} this download{r.resource_type === "file" ? " and the stored file is deleted" : ""}.</>} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {resources.length > 1 && <ReorderList table="lesson_resources" caption="Resource order" items={resources.map((r) => ({ id: r.id, label: r.title }))} />}
            <h3 className="text-base">Upload a file</h3>
            <ResourceUpload lessonId={lesson.id} />
            <h3 className="text-base">Add a link</h3>
            <LinkResourceForm lessonId={lesson.id} />
          </section>
        </div>
        <div className="grid content-start gap-4">
          <StatusControls entity="lesson" id={lesson.id} status={lesson.status} label={lesson.title} problems={problems} historyCount={learners}
            back={`/admin/modules/${lesson.module_id}`} dependants={[`${learners} learner progress record${learners === 1 ? "" : "s"}`]} />
        </div>
      </div>
    </>
  );
}
