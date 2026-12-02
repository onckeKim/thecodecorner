import type { Metadata } from "next";

import { Crumbs } from "@/components/admin/crumbs";
import { ModuleForm } from "@/components/admin/curriculum-forms";
import { PageHeader } from "@/components/ui/page-header";
import { listCourses } from "@/server/admin/curriculum";

export const metadata: Metadata = { title: "New module" };

export default async function NewModulePage({ searchParams }: { searchParams: Promise<{ course?: string }> }) {
  const { course } = await searchParams;
  const { courses } = await listCourses({});
  return (
    <>
      <Crumbs items={[{ href: "/admin/modules", label: "Modules" }, { label: "New" }]} />
      <PageHeader title="New module" />
      <div className="card"><ModuleForm courses={courses.filter((c) => c.status !== "archived").map((c) => ({ value: c.id, label: `${c.pathTitle} › ${c.title}` }))} defaultCourse={course} /></div>
    </>
  );
}
