"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";

import { CodeBlock } from "@/components/curriculum/code-block";
import { InlineText } from "@/components/curriculum/inline-text";
import { Callout } from "@/components/ui/callout";
import { formatClock, secondsRemaining } from "@/lib/assessment/state";
import { cn } from "@/lib/utils";
import { saveAnswerAction, submitAttemptAction } from "@/server/assessment/actions";
import type { AttemptQuestion } from "@/server/assessment/service";

type SaveState = "idle" | "saving" | "saved" | "error";
type Answer = { optionIds: string[]; text: string };

type Props = {
  attemptId: string;
  attemptNumber: number;
  title: string;
  passMark: number;
  questions: AttemptQuestion[];
  expiresAt: string | null;
  serverNow: string;
  lessonRef: { pathSlug: string; courseSlug: string; moduleSlug: string; lessonSlug: string };
  lessonHref: string;
};

const KEYS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const TYPE_HINT: Record<AttemptQuestion["question_type"], string> = {
  single_choice: "Choose one answer.",
  true_false: "Choose true or false.",
  multiple_choice: "Select all that apply. You need every correct option, and no incorrect ones, to score.",
  short_answer: "Type your answer.",
};

const isAnswered = (q: AttemptQuestion, a: Answer | undefined) =>
  q.question_type === "short_answer" ? !!a?.text.trim() : (a?.optionIds.length ?? 0) > 0;

/**
 * Takes an attempt. Answers are saved to the server as they change (choices immediately,
 * short answers when you pause or leave the field) and restored on refresh. The browser
 * never scores anything: submission asks the server to score and then shows its result.
 */
export function AssessmentRunner({ attemptId, attemptNumber, title, passMark, questions, expiresAt, serverNow, lessonRef, lessonHref }: Props) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Record<string, Answer>>(() =>
    Object.fromEntries(questions.map((q) => [q.id, { optionIds: q.selected_option_ids, text: q.text_response ?? "" }])),
  );
  const [saveState, setSaveState] = useState<Record<string, SaveState>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const firstUnanswered = questions.findIndex((q) => !q.answered);
  const [index, setIndex] = useState(firstUnanswered === -1 ? 0 : firstUnanswered);
  const [reviewing, setReviewing] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, startSubmit] = useTransition();
  const textTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const savedText = useRef<Record<string, string>>(Object.fromEntries(questions.map((q) => [q.id, q.text_response ?? ""])));
  const headingRef = useRef<HTMLHeadingElement>(null);
  const finished = useRef(false);

  const unanswered = useMemo(() => questions.filter((q) => !isAnswered(q, answers[q.id])), [questions, answers]);
  const current = questions[index]!;

  // ---- submission -------------------------------------------------------------------
  const submit = useCallback(() => {
    if (finished.current) return;
    setSubmitError(null);
    startSubmit(async () => {
      const result = await submitAttemptAction({ attemptId, ...lessonRef });
      if (result.ok) {
        finished.current = true;
        router.replace(result.resultHref);
      } else {
        setSubmitError(result.message);
      }
    });
  }, [attemptId, lessonRef, router]);

  // ---- saving -----------------------------------------------------------------------
  const persist = useCallback(
    async (q: AttemptQuestion, answer: Answer) => {
      setSaveState((s) => ({ ...s, [q.id]: "saving" }));
      const result = await saveAnswerAction(
        q.question_type === "short_answer"
          ? { attemptQuestionId: q.id, text: answer.text.trim() || null }
          : { attemptQuestionId: q.id, optionIds: answer.optionIds },
      ).catch(() => ({ ok: false as const, message: "Your answer may not have been saved. Check your connection and try again." }));
      if (result.ok) {
        if (q.question_type === "short_answer") savedText.current[q.id] = answer.text;
        setSaveState((s) => ({ ...s, [q.id]: "saved" }));
        setSaveError(null);
        return;
      }
      if ("expired" in result && result.expired) {
        // The server has already scored the attempt; submitting again just returns its result.
        setSaveError(result.message);
        submit();
        return;
      }
      if ("submitted" in result && result.submitted) {
        router.refresh();
        return;
      }
      setSaveState((s) => ({ ...s, [q.id]: "error" }));
      setSaveError(result.message);
    },
    [submit, router],
  );

  const choose = (q: AttemptQuestion, optionId: string, checked: boolean) => {
    const prev = answers[q.id]?.optionIds ?? [];
    const optionIds = q.question_type === "multiple_choice"
      ? checked ? [...new Set([...prev, optionId])] : prev.filter((id) => id !== optionId)
      : [optionId];
    const next = { optionIds, text: "" };
    setAnswers((a) => ({ ...a, [q.id]: next }));
    void persist(q, next);
  };

  const flushText = (q: AttemptQuestion) => {
    clearTimeout(textTimers.current[q.id]);
    const a = answers[q.id];
    if (a && a.text !== savedText.current[q.id]) void persist(q, a);
  };

  const type = (q: AttemptQuestion, text: string) => {
    const next = { optionIds: [], text };
    setAnswers((a) => ({ ...a, [q.id]: next }));
    setSaveState((s) => ({ ...s, [q.id]: "idle" }));
    clearTimeout(textTimers.current[q.id]);
    textTimers.current[q.id] = setTimeout(() => void persist(q, next), 1200);
  };

  const go = (i: number) => {
    if (current.question_type === "short_answer") flushText(current);
    setReviewing(false);
    setIndex(i);
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  const openReview = () => {
    if (current.question_type === "short_answer") flushText(current);
    setReviewing(true);
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  // ---- timer (server time is the authority) -----------------------------------------------
  const [loadedAt] = useState(() => Date.now());
  const [remaining, setRemaining] = useState<number | null>(() => (expiresAt ? secondsRemaining(expiresAt, serverNow, loadedAt, Date.now()) : null));
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    if (!expiresAt) return;
    const announced = new Set<number>();
    const tick = () => {
      const left = secondsRemaining(expiresAt, serverNow, loadedAt, Date.now());
      setRemaining(left);
      for (const mark of [300, 60]) {
        if (left <= mark && left > 0 && !announced.has(mark)) {
          announced.add(mark);
          setAnnouncement(`${mark / 60} minute${mark === 60 ? "" : "s"} left.`);
        }
      }
      if (left <= 0 && !finished.current) {
        setAnnouncement("Time is up. Submitting your saved answers.");
        submit();
      }
    };
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [expiresAt, serverNow, loadedAt, submit]);

  const timeUp = remaining === 0;
  const answeredCount = questions.length - unanswered.length;

  return (
    <div className="grid gap-6">
      {/* Status bar: progress (not score) and timer */}
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <p className="m-0 text-sm">
          <b>{title}</b> · Attempt {attemptNumber} · Pass mark {passMark}%
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="tag">{answeredCount} of {questions.length} answered</span>
          {remaining != null && (
            <span
              className={cn("tag font-code", remaining <= 60 && "text-error")}
              style={remaining <= 60 ? { borderColor: "var(--error)" } : undefined}
              role="timer"
              aria-label={`Time remaining: ${formatClock(remaining)}`}
            >
              ⏱ {formatClock(remaining)}
            </span>
          )}
        </div>
        <p className="sr-only" aria-live="polite">{announcement}</p>
      </div>

      {/* Question navigator */}
      <nav aria-label="Questions">
        <ol className="m-0 flex list-none flex-wrap gap-2 p-0">
          {questions.map((q, i) => {
            const done = isAnswered(q, answers[q.id]);
            const here = !reviewing && i === index;
            return (
              <li key={q.id}>
                <button
                  type="button"
                  onClick={() => go(i)}
                  aria-current={here ? "step" : undefined}
                  aria-label={`Question ${i + 1}, ${done ? "answered" : "not answered"}`}
                  className={cn(
                    "grid size-9 place-items-center rounded-[var(--radius-sm)] border font-code text-xs font-semibold transition-colors",
                    here ? "border-accent bg-accent text-on-accent" : done ? "border-accent bg-accent-soft text-accent" : "border-line-strong bg-surface text-muted",
                  )}
                >
                  {done && !here ? "✓" : i + 1}
                </button>
              </li>
            );
          })}
          <li>
            <button type="button" onClick={openReview} aria-current={reviewing ? "step" : undefined} className={cn("btn btn--sm", reviewing ? "btn--primary" : "btn--ghost")}>
              Review &amp; submit
            </button>
          </li>
        </ol>
      </nav>

      {saveError && <Callout variant="error" role="alert">{saveError}</Callout>}

      {reviewing ? (
        <section className="question grid gap-4" aria-labelledby="review-heading">
          <h2 id="review-heading" ref={headingRef} tabIndex={-1} className="m-0 text-xl outline-none">Review and submit</h2>
          {unanswered.length > 0 ? (
            <Callout variant="hint" title={`${unanswered.length} unanswered question${unanswered.length === 1 ? "" : "s"}.`}>
              Unanswered questions score 0 points. You can go back to them before submitting:{" "}
              {unanswered.map((q, i) => (
                <span key={q.id}>
                  {i > 0 && ", "}
                  <button type="button" className="link" onClick={() => go(questions.indexOf(q))}>question {questions.indexOf(q) + 1}</button>
                </span>
              ))}
            </Callout>
          ) : (
            <Callout variant="success" title="Every question is answered.">Once you submit, your answers can’t be changed.</Callout>
          )}
          {Object.values(saveState).includes("error") && (
            <Callout variant="error">Some answers weren’t saved. Go back to those questions and change the answer to retry, or submit with the answers that were saved.</Callout>
          )}
          {submitError && <Callout variant="error" role="alert">{submitError}</Callout>}
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn btn--primary" onClick={submit} disabled={submitting} aria-busy={submitting}>
              {submitting ? "Submitting and scoring…" : unanswered.length ? "Submit anyway" : "Submit answers"}
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => go(firstUnansweredIndex(questions, answers))} disabled={submitting}>
              Back to questions
            </button>
          </div>
          <p className="m-0 text-xs text-subtle">Your score is calculated on our server when you submit.</p>
        </section>
      ) : (
        <QuestionView
          key={current.id}
          q={current}
          index={index}
          total={questions.length}
          answer={answers[current.id]}
          saveState={saveState[current.id] ?? "idle"}
          disabled={timeUp || submitting}
          headingRef={headingRef}
          onChoose={(id, checked) => choose(current, id, checked)}
          onType={(t) => type(current, t)}
          onBlurText={() => flushText(current)}
          onRetry={() => void persist(current, answers[current.id] ?? { optionIds: [], text: "" })}
        />
      )}

      {!reviewing && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" className="btn btn--ghost" onClick={() => go(index - 1)} disabled={index === 0}>← Previous</button>
          {index < questions.length - 1 ? (
            <button type="button" className="btn btn--primary" onClick={() => go(index + 1)}>Next question →</button>
          ) : (
            <button type="button" className="btn btn--primary" onClick={openReview}>Review &amp; submit</button>
          )}
        </div>
      )}

      {timeUp && submitError && (
        <Callout variant="error" role="alert">
          Time is up, but we couldn’t reach the server to submit. Your saved answers will be scored automatically.{" "}
          <a className="link" href={lessonHref}>Back to the lesson</a>
        </Callout>
      )}
    </div>
  );
}

function firstUnansweredIndex(questions: AttemptQuestion[], answers: Record<string, Answer>) {
  const i = questions.findIndex((q) => !isAnswered(q, answers[q.id]));
  return i === -1 ? 0 : i;
}

function QuestionView({
  q, index, total, answer, saveState, disabled, headingRef, onChoose, onType, onBlurText, onRetry,
}: {
  q: AttemptQuestion;
  index: number;
  total: number;
  answer: Answer | undefined;
  saveState: SaveState;
  disabled: boolean;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onChoose: (optionId: string, checked: boolean) => void;
  onType: (text: string) => void;
  onBlurText: () => void;
  onRetry: () => void;
}) {
  const promptId = `q-${q.id}-prompt`;
  const hintId = `q-${q.id}-hint`;
  const multiple = q.question_type === "multiple_choice";
  return (
    <section className="question" aria-labelledby={promptId}>
      <div className="question__head">
        <span className="tag">{q.points} point{q.points === 1 ? "" : "s"}</span>
        <span className="question__num">Question {index + 1} of {total}</span>
      </div>
      <h2 id={promptId} ref={headingRef} tabIndex={-1} className="mb-2 text-xl outline-none"><InlineText text={q.prompt} /></h2>
      <p id={hintId} className="mt-0 mb-4 text-sm text-muted">{TYPE_HINT[q.question_type]}</p>
      {q.code && <div className="mb-4"><CodeBlock code={q.code.code} language={q.code.language} /></div>}

      {q.question_type === "short_answer" ? (
        <div className="grid gap-2">
          <label htmlFor={`q-${q.id}-input`} className="sr-only">Your answer</label>
          <input
            id={`q-${q.id}-input`}
            className="input"
            type="text"
            maxLength={500}
            autoComplete="off"
            spellCheck={false}
            value={answer?.text ?? ""}
            aria-describedby={hintId}
            disabled={disabled}
            onChange={(e) => onType(e.target.value)}
            onBlur={onBlurText}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onBlurText(); } }}
          />
        </div>
      ) : (
        <fieldset className="choices" aria-labelledby={promptId} aria-describedby={hintId}>
          <ul className="options">
            {q.options.map((o, i) => {
              const checked = answer?.optionIds.includes(o.id) ?? false;
              return (
                <li key={o.id}>
                  <label className="option">
                    <input
                      className="sr-only"
                      type={multiple ? "checkbox" : "radio"}
                      name={`q-${q.id}`}
                      value={o.id}
                      checked={checked}
                      disabled={disabled}
                      onChange={(e) => onChoose(o.id, e.target.checked)}
                    />
                    <span className="option__key" aria-hidden="true">{KEYS[i]}</span>
                    <span className="min-w-0 break-words"><InlineText text={o.text} /></span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}

      <p className="m-0 mt-2 min-h-5 text-xs text-subtle" aria-live="polite">
        {saveState === "saving" && "Saving…"}
        {saveState === "saved" && "✓ Answer saved"}
        {saveState === "error" && (
          <span className="text-error">
            Not saved.{" "}
            <button type="button" className="link" onClick={onRetry}>Retry</button>
          </span>
        )}
      </p>
    </section>
  );
}
