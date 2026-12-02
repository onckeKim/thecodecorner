import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AssessmentForm } from "@/components/admin/assessment-forms";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { Crumbs } from "@/components/admin/crumbs";
import { ReorderList } from "@/components/admin/reorder-list";
import { StatusControls } from "@/components/admin/status-controls";
import { PageHeader } from "@/components/ui/page-header";
import { deleteQuestionAction } from "@/server/admin/assessment-actions";
import { getAssessment } from "@/server/admin/assessments";
import { lessonOptions } from "@/server/admin/curriculum";

export const metadata: Metadata = { title: "Assessment" };

const TYPE: Record<string, string> = { single_choice: "Single choice", multiple_choice: "Multiple response", true_false: "True/false", short_answer: "Short answer" };

export default async function AdminAssessmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [data, lessons] = await Promise.all([getAssessment(id).catch(() => null), lessonOptions()]);
  if (!data) notFound();
  const { assessment: a, questions, attempts, problems } = data;
  const total = questions.filter((q) => q.is_active).reduce((n, q) => n + q.points, 0);
  return (
    <>
      <Crumbs items={[{ href: "/admin/assessments", label: "Assessments" }, { label: a.title }]} />
      <PageHeader title={a.title} description={`${questions.filter((q) => q.is_active).length} active questions · ${total} points · ${attempts} attempt${attempts === 1 ? "" : "s"} so far`}
        actions={<Link className="btn btn--ghost" href={`/admin/assessments/${a.id}/preview`}>Preview</Link>} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 content-start gap-6">
          <section className="card" aria-labelledby="settings"><h2 id="settings" className="mb-4 text-xl">Settings</h2><AssessmentForm a={a} lessons={lessons} /></section>
          <section className="card grid gap-3" aria-labelledby="qs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="qs" className="text-xl">Questions</h2>
              <Link className="btn btn--primary btn--sm" href={`/admin/assessments/${a.id}/questions/new`}>Add question</Link>
            </div>
            {attempts > 0 && <p className="text-xs text-muted">Learners have attempted this assessment. Their attempts keep the questions as they were; changes apply to new attempts.</p>}
            <ReorderList table="assessment_questions" caption="Question order" empty="No questions yet."
              items={questions.map((q) => ({ id: q.id, label: q.prompt.length > 80 ? `${q.prompt.slice(0, 80)}…` : q.prompt, href: `/admin/assessments/${a.id}/questions/${q.id}`,
                meta: `${TYPE[q.question_type]} · ${q.points} pt${q.points === 1 ? "" : "s"}${q.is_active ? "" : " · inactive"}` }))} />
            {questions.length > 0 && (
              <details>
                <summary className="cursor-pointer text-sm">Delete a question</summary>
                <ul className="mt-2 grid list-none gap-2 p-0">
                  {questions.map((q, i) => (
                    <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span>Question {i + 1}: {q.prompt.slice(0, 60)}</span>
                      <ConfirmAction action={deleteQuestionAction} values={{ id: q.id }} label="Delete" tone="danger" title={`Delete question ${i + 1}?`}
                        consequence="It's removed from future attempts. Learners' past attempts keep their own copy of the question and their score." />
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        </div>
        <StatusControls entity="assessment" id={a.id} status={a.status} label={a.title} problems={problems} historyCount={attempts}
          dependants={[`${attempts} learner attempt${attempts === 1 ? "" : "s"}`, ...(a.required_for_completion ? ["Required to complete its lesson"] : [])]} />
      </div>
    </>
  );
}
