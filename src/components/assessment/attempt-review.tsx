import { CodeBlock } from "@/components/curriculum/code-block";
import { InlineText } from "@/components/curriculum/inline-text";
import { cn } from "@/lib/utils";
import type { AttemptQuestion } from "@/server/assessment/service";

const KEYS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Per-question review of a submitted attempt. Correct answers and explanations only appear
 * when the server included them (the assessment's feedback settings), never from the client.
 */
export function AttemptReview({ questions, showAnswers }: { questions: AttemptQuestion[]; showAnswers: boolean }) {
  return (
    <ol className="m-0 grid list-none gap-5 p-0">
      {questions.map((q, i) => {
        const correctIds = q.correct_option_ids ?? [];
        const verdict = q.is_correct ? "Correct" : q.answered ? "Incorrect" : "Not answered";
        return (
          <li key={q.id}>
            <section className="question" aria-labelledby={`r-${q.id}`}>
              <div className="question__head">
                <span className={cn("tag", q.is_correct ? "text-success" : "text-error")} style={{ borderColor: q.is_correct ? "var(--success)" : "var(--error)" }}>
                  {q.is_correct ? "✓" : "✗"} {verdict}
                </span>
                <span className="tag">{q.points_earned ?? 0} / {q.points} point{q.points === 1 ? "" : "s"}</span>
                <span className="question__num">Question {i + 1}</span>
              </div>
              <h3 id={`r-${q.id}`} className="text-lg"><InlineText text={q.prompt} /></h3>
              {q.code && <div className="mb-4"><CodeBlock code={q.code.code} language={q.code.language} /></div>}

              {q.question_type === "short_answer" ? (
                <dl className="m-0 grid gap-2 text-sm">
                  <div><dt className="inline font-semibold">Your answer: </dt><dd className="inline">{q.text_response ? <code>{q.text_response}</code> : <i>not answered</i>}</dd></div>
                  {showAnswers && q.accepted_answer && (
                    <div><dt className="inline font-semibold">Accepted answer: </dt><dd className="inline"><code>{q.accepted_answer}</code></dd></div>
                  )}
                </dl>
              ) : (
                <ul className="options" aria-label="Options">
                  {q.options.map((o, j) => {
                    const chosen = q.selected_option_ids.includes(o.id);
                    // Without answer reveal, only the learner's own choices are marked (right or wrong).
                    const right = showAnswers ? correctIds.includes(o.id) : chosen && !!q.is_correct;
                    const wrong = chosen && (showAnswers ? !correctIds.includes(o.id) : !q.is_correct);
                    const notes = [chosen && "your answer", showAnswers && right && "correct answer"].filter(Boolean).join(", ");
                    return (
                      <li key={o.id}>
                        <div className={cn("option", right && "is-correct", wrong && "is-wrong")} aria-label={`${o.text}${notes ? ` (${notes})` : ""}`}>
                          <span className="option__key" aria-hidden="true">{KEYS[j]}</span>
                          <span className="min-w-0 flex-1 break-words"><InlineText text={o.text} /></span>
                          {notes && <span className="flex-none font-code text-xs text-subtle" aria-hidden="true">{notes}</span>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {q.explanation && (
                <div className={cn("callout", q.is_correct ? "callout--success" : "callout--hint", "mt-4")}>
                  <strong>Explanation.</strong> <InlineText text={q.explanation} />
                </div>
              )}
            </section>
          </li>
        );
      })}
    </ol>
  );
}
