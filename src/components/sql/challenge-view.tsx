"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { CodeBlock } from "@/components/curriculum/code-block";
import { InlineText } from "@/components/curriculum/inline-text";
import { Callout } from "@/components/ui/callout";
import type { DatasetInfo } from "@/lib/sql/types";
import { getSolutionAction, revealHintAction, submitSqlChallengeAction, type SubmitChallengeResult } from "@/server/sql/actions";
import type { AttemptSummary } from "@/server/sql/service";

import { SqlWorkbench } from "./sql-workbench";

type Props = {
  exerciseId: string;
  userId: string;
  pathSlug: string;
  dataset: DatasetInfo;
  starterSql: string;
  initialSql?: string;
  hints: Array<{ id: string; text: string; revealed: boolean }>;
  passed: boolean;
  solutionAvailableAfterPass: boolean;
  history: AttemptSummary[];
  maxAttempts: number | null;
  nextHref: string | null;
  lessonHref: string;
};

const STATUS_TEXT = { success: "Ran", error: "SQL error", rejected: "Not allowed" } as const;

export function ChallengeView(p: Props) {
  const router = useRouter();
  const [result, setResult] = useState<SubmitChallengeResult | null>(null);
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useState(() => p.hints.filter((h) => h.revealed).length);
  const [solution, setSolution] = useState<string | null>(null);
  const [solutionError, setSolutionError] = useState<string | null>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const passed = p.passed || (result?.ok && result.challengePassed) || false;

  const submit = (sql: string) => {
    startTransition(async () => {
      const r = await submitSqlChallengeAction({ exerciseId: p.exerciseId, sql, requestId: crypto.randomUUID(), pathSlug: p.pathSlug }).catch(
        () => ({ ok: false as const, kind: "not_counted" as const, title: "Couldn't reach the server", message: "Check your connection and submit again. Your query is still in the editor." }),
      );
      setResult(r);
      requestAnimationFrame(() => feedbackRef.current?.focus());
      if (r.ok) router.refresh();
    });
  };

  const revealNext = () => {
    const hint = p.hints[shown];
    if (!hint) return;
    setShown(shown + 1);
    void revealHintAction(hint.id);
  };

  const showSolution = async () => {
    const r = await getSolutionAction(p.exerciseId);
    if (r.ok) setSolution(r.sql);
    else setSolutionError(r.message);
  };

  return (
    <div className="grid gap-8">
      <SqlWorkbench
        dataset={p.dataset}
        starterSql={p.starterSql}
        initialSql={p.initialSql}
        draftKey={`tcc:challenge:${p.userId}:${p.exerciseId}`}
        submit={{ label: "Submit challenge", pending, onSubmit: submit }}
      >
        <div ref={feedbackRef} tabIndex={-1} className="outline-none" aria-live="polite">
          {pending && <p className="m-0 text-sm text-muted">Checking your query on the server…</p>}
          {!pending && result && (
            result.ok ? (
              <Callout variant={result.passed ? "success" : result.kind === "result" ? "hint" : "error"} title={`${result.title}.`} role="status">
                {result.message}
                {result.summary && !result.passed && (
                  <span className="mt-1 block font-code text-xs">Your result: {result.summary.rowCount} row{result.summary.rowCount === 1 ? "" : "s"} · columns: {result.summary.columns.join(", ") || "none"}</span>
                )}
                <span className="mt-1 block text-xs">Attempt {result.attemptNumber}{result.passed ? " · challenge complete ✓" : " · saved"}{result.lessonCompleted && result.passed ? " · lesson complete ✓" : ""}</span>
              </Callout>
            ) : (
              <Callout variant="error" title={`${result.title}.`} role="alert">{result.message}</Callout>
            )
          )}
          {!pending && result?.ok && result.passed && (
            <div className="mt-3 flex flex-wrap gap-3">
              {p.nextHref ? <Link className="btn btn--primary btn--sm" href={p.nextHref}>Next challenge →</Link> : <Link className="btn btn--primary btn--sm" href={p.lessonHref}>Back to the lesson</Link>}
            </div>
          )}
        </div>
      </SqlWorkbench>

      {/* Hints */}
      {p.hints.length > 0 && (
        <section aria-labelledby="hints-heading" className="grid gap-3">
          <h2 id="hints-heading" className="m-0 text-lg">Hints</h2>
          {shown === 0 && <p className="m-0 text-sm text-muted">Stuck? Reveal hints one at a time. Using hints never affects whether you pass.</p>}
          <ol className="m-0 grid list-none gap-2 p-0">
            {p.hints.slice(0, shown).map((h, i) => (
              <li key={h.id} className="callout callout--hint"><strong>Hint {i + 1}.</strong> <InlineText text={h.text} /></li>
            ))}
          </ol>
          {shown < p.hints.length && (
            <div><button type="button" className="btn btn--ghost btn--sm" onClick={revealNext}>Show hint {shown + 1} of {p.hints.length}</button></div>
          )}
        </section>
      )}

      {/* Model solution (only when configured and after passing) */}
      {passed && p.solutionAvailableAfterPass && (
        <section aria-labelledby="solution-heading" className="grid gap-3">
          <h2 id="solution-heading" className="m-0 text-lg">Model solution</h2>
          {solution ? (
            <>
              <CodeBlock code={solution} language="sql" filename="model-solution.sql" />
              <p className="m-0 text-sm text-muted">Your query doesn’t need to look like this: any query that returns the same result passes.</p>
            </>
          ) : (
            <div><button type="button" className="btn btn--ghost btn--sm" onClick={() => void showSolution()}>Compare with the model solution</button></div>
          )}
          {solutionError && <p className="m-0 text-sm text-muted">{solutionError}</p>}
        </section>
      )}

      {/* Attempt history */}
      {p.history.length > 0 && (
        <section aria-labelledby="history-heading" className="grid gap-3">
          <h2 id="history-heading" className="m-0 text-lg">Your submissions</h2>
          {p.maxAttempts != null && <p className="m-0 text-sm text-muted">{p.history.length} of {p.maxAttempts} attempts used.</p>}
          <ol className="m-0 grid list-none gap-2 p-0">
            {p.history.slice(0, 10).map((a) => (
              <li key={a.id}>
                <details className="card p-3">
                  <summary className="cursor-pointer text-sm">
                    <b>Attempt {a.attemptNumber}</b> · {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(a.createdAt))} ·{" "}
                    {a.passed ? <span className="font-medium text-success">✓ Passed</span> : <span>{a.status === "success" ? "✗ Not correct" : STATUS_TEXT[a.status]}</span>}
                  </summary>
                  <pre className="code mt-3 mb-0 whitespace-pre-wrap">{a.sql}</pre>
                </details>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
