import type { Metadata } from "next";

import { QuestionForm } from "@/components/admin/assessment-forms";
import { Crumbs } from "@/components/admin/crumbs";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "New question" };

export default async function NewQuestionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <>
      <Crumbs items={[{ href: "/admin/assessments", label: "Assessments" }, { href: `/admin/assessments/${id}`, label: "Assessment" }, { label: "New question" }]} />
      <PageHeader title="New question" />
      <div className="card"><QuestionForm assessmentId={id} /></div>
    </>
  );
}
