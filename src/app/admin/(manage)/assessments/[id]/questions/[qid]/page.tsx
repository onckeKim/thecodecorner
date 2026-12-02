import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { QuestionForm } from "@/components/admin/assessment-forms";
import { Crumbs } from "@/components/admin/crumbs";
import { PageHeader } from "@/components/ui/page-header";
import { getAssessment } from "@/server/admin/assessments";

export const metadata: Metadata = { title: "Edit question" };

export default async function EditQuestionPage({ params }: { params: Promise<{ id: string; qid: string }> }) {
  const { id, qid } = await params;
  const data = await getAssessment(id).catch(() => null);
  const index = data?.questions.findIndex((q) => q.id === qid) ?? -1;
  if (!data || index < 0) notFound();
  return (
    <>
      <Crumbs items={[{ href: "/admin/assessments", label: "Assessments" }, { href: `/admin/assessments/${id}`, label: data.assessment.title }, { label: `Question ${index + 1}` }]} />
      <PageHeader title={`Question ${index + 1}`} />
      <div className="card"><QuestionForm assessmentId={id} q={data.questions[index]} /></div>
    </>
  );
}
