import type { Metadata } from "next";

import { Crumbs } from "@/components/admin/crumbs";
import { CourseForm } from "@/components/admin/curriculum-forms";
import { PageHeader } from "@/components/ui/page-header";
import { listPaths } from "@/server/admin/curriculum";

export const metadata: Metadata = { title: "New course" };

export default async function NewCoursePage({ searchParams }: { searchParams: Promise<{ path?: string }> }) {
  const { path } = await searchParams;
  const paths = await listPaths();
  return (
    <>
      <Crumbs items={[{ href: "/admin/courses", label: "Courses" }, { label: "New" }]} />
      <PageHeader title="New course" description="Courses start as drafts. Add modules and lessons, then publish." />
      <div className="card"><CourseForm paths={paths.filter((p) => p.status !== "archived").map((p) => ({ value: p.id, label: p.title }))} defaultPath={path} /></div>
    </>
  );
}
