import type { Metadata } from "next";

import { Crumbs } from "@/components/admin/crumbs";
import { ProjectForm } from "@/components/admin/project-forms";
import { PageHeader } from "@/components/ui/page-header";
import { lessonOptions, listPaths } from "@/server/admin/curriculum";

export const metadata: Metadata = { title: "New project" };

export default async function NewProjectPage({ searchParams }: { searchParams: Promise<{ lesson?: string }> }) {
  const { lesson } = await searchParams;
  const [paths, lessons] = await Promise.all([listPaths(), lessonOptions({ completionType: "project" })]);
  return (
    <>
      <Crumbs items={[{ href: "/admin/projects", label: "Projects" }, { label: "New" }]} />
      <PageHeader title="New project" description="Projects start as drafts. Add the brief, deliverables and rubric before publishing." />
      <div className="card"><ProjectForm paths={paths.map((p) => ({ value: p.id, label: p.title }))} lessons={lessons} defaultLesson={lesson} defaultPath={paths[0]?.id} /></div>
    </>
  );
}
