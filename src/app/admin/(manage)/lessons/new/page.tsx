import type { Metadata } from "next";

import { Crumbs } from "@/components/admin/crumbs";
import { LessonForm } from "@/components/admin/curriculum-forms";
import { PageHeader } from "@/components/ui/page-header";
import { moduleOptions } from "@/server/admin/curriculum";

export const metadata: Metadata = { title: "New lesson" };

export default async function NewLessonPage({ searchParams }: { searchParams: Promise<{ module?: string }> }) {
  const { module } = await searchParams;
  return (
    <>
      <Crumbs items={[{ href: "/admin/lessons", label: "Lessons" }, { label: "New" }]} />
      <PageHeader title="New lesson" description="Create the lesson, then add its content blocks and resources." />
      <div className="card"><LessonForm modules={await moduleOptions()} defaultModule={module} /></div>
    </>
  );
}
