import type { Metadata } from "next";

import { AssessmentForm } from "@/components/admin/assessment-forms";
import { Crumbs } from "@/components/admin/crumbs";
import { PageHeader } from "@/components/ui/page-header";
import { lessonOptions } from "@/server/admin/curriculum";

export const metadata: Metadata = { title: "New assessment" };

export default async function NewAssessmentPage({ searchParams }: { searchParams: Promise<{ lesson?: string }> }) {
  const { lesson } = await searchParams;
  return (
    <>
      <Crumbs items={[{ href: "/admin/assessments", label: "Assessments" }, { label: "New" }]} />
      <PageHeader title="New assessment" description="Create the assessment, then add questions. It can be published once every question is valid." />
      <div className="card"><AssessmentForm lessons={await lessonOptions()} defaultLesson={lesson} /></div>
    </>
  );
}
