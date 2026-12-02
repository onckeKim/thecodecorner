import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CodeBlock } from "@/components/curriculum/code-block";
import { InlineText } from "@/components/curriculum/inline-text";
import { Callout } from "@/components/ui/callout";
import { getAssessment } from "@/server/admin/assessments";

export const metadata: Metadata = { title: "Assessment preview" };

/**
 * Administrator preview: questions in their configured order with options, the correct
 * answers and explanations. No attempt is created and nothing is recorded.
 */
export default async function AssessmentPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getAssessment(id).catch(() => null);
  if (!data) notFound();
  const { assessment: a, questions, problems } = data;
  const active = questions.filter((q) => q.is_active);
  const total = active.reduce((n, q) => n + q.points, 0);
  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <Callout variant="hint" title="Administrator preview.">
        No attempt is created. Learners never see the answer key on this page. <Link className="link" href={`/admin/assessments/${id}`}>Back to the assessment</Link>
      </Callout>
      <header>
        <h1 className="text-3xl">{a.title}</h1>
        <ul className="mt-3 grid list-none gap-1 p-0 text-sm text-muted">
          <li>Pass mark: {a.pass_mark_percent}% ({Math.ceil((a.pass_mark_percent / 100) * total)} of {total} points)</li>
          <li>Attempts: {a.max_attempts ?? "unlimited"} · Time limit: {a.time_limit_seconds ? `${Math.round(a.time_limit_seconds / 60)} minutes` : "none"}</li>
          <li>Question order: {a.shuffle_questions ? "shuffled for each attempt" : "fixed"} · Options: {a.shuffle_answers ? "shuffled" : "fixed"}</li>
          <li>After submitting: {a.show_answers_after_submission ? "correct answers shown" : "correct answers hidden"}, {a.show_explanations ? "explanations shown" : "explanations hidden"}</li>
        </ul>
      </header>
      {problems.length > 0 && <Callout variant="error" title="Can't be published yet:"><ul className="mt-1 list-disc pl-5">{problems.map((p) => <li key={p}>{p}</li>)}</ul></Callout>}
      <ol className="m-0 grid list-none gap-4 p-0">
        {active.map((q, i) => {
          const correct = new Set(q.key?.correct_option_ids ?? []);
          return (
            <li key={q.id} className="question">
              <div className="question__head"><span className="question__num">Question {i + 1}</span><span className="text-xs text-muted">{q.points} point{q.points === 1 ? "" : "s"}</span></div>
              <h2 className="text-lg"><InlineText text={q.prompt} /></h2>
              {q.code?.code && <CodeBlock code={q.code.code} language={q.code.language ?? "sql"} />}
              {q.question_type === "short_answer" ? (
                <p className="text-sm">Accepted answers: <b>{q.key?.accepted_answers.join(" · ") || "none"}</b>{q.key?.case_sensitive ? " (case-sensitive)" : ""}</p>
              ) : (
                <ul className="options">
                  {q.options.map((o, j) => (
                    <li key={o.id} className={`option ${correct.has(o.id) ? "is-correct" : ""}`}>
                      <span className="option__key">{String.fromCharCode(65 + j)}</span>
                      <span>{o.option_text}{correct.has(o.id) && <b className="ml-2 text-success">✓ correct</b>}</span>
                    </li>
                  ))}
                </ul>
              )}
              {q.key?.explanation && <p className="text-sm text-muted"><b>Explanation.</b> {q.key.explanation}</p>}
            </li>
          );
        })}
      </ol>
      {!active.length && <p className="text-muted">No active questions.</p>}
    </div>
  );
}
