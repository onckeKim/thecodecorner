"use client";

import { useActionState, useState } from "react";

import { SubmitButton } from "@/components/ui/submit-button";
import { outcomeProblem, scorePreview, type ReviewOutcome } from "@/lib/projects/review";
import { submitReviewAction, type ReviewFormState } from "@/server/projects/review-actions";
import type { RubricCriterion } from "@/server/projects/service";

const OUTCOMES: { value: ReviewOutcome; label: string; help: string }[] = [
  { value: "passed", label: "Passed", help: "The project meets the requirements. Completes the project lesson." },
  { value: "changes_requested", label: "Changes requested", help: "The learner should fix specific issues and resubmit." },
  { value: "not_passed", label: "Not passed", help: "The submission doesn’t meet the requirements. The learner can start a new submission if any remain." },
];

/** Rubric scoring + outcome. Shows the calculated score; the database recalculates and enforces it. */
export function ReviewForm({ submissionId, expectedUpdatedAt, rubric, passMark }: { submissionId: string; expectedUpdatedAt: string; rubric: RubricCriterion[]; passMark: number }) {
  const [state, action] = useActionState<ReviewFormState, FormData>(submitReviewAction, { status: "idle" });
  const [points, setPoints] = useState<Record<string, number | null>>({});
  const [outcome, setOutcome] = useState<ReviewOutcome | null>(null);
  const [feedback, setFeedback] = useState("");
  const [nextSteps, setNextSteps] = useState("");
  const preview = scorePreview(rubric.map((c) => ({ id: c.id, title: c.title, maxPoints: c.maxPoints, minPoints: c.minPoints })), points, passMark);
  const problem = outcome ? outcomeProblem(outcome, preview, passMark, feedback + nextSteps) : "Choose an outcome.";

  return (
    <form action={action} className="grid gap-6">
      <input type="hidden" name="submissionId" value={submissionId} />
      <input type="hidden" name="expectedUpdatedAt" value={expectedUpdatedAt} />

      <fieldset className="grid gap-4">
        <legend className="mb-2 text-lg font-semibold">Rubric</legend>
        {rubric.map((c) => {
          const v = points[c.id];
          const bad = v != null && (!Number.isInteger(v) || v < 0 || v > c.maxPoints);
          return (
            <div key={c.id} className="card grid gap-3 p-4">
              <input type="hidden" name="criterionId" value={c.id} />
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <label htmlFor={`points-${c.id}`} className="font-medium text-ink">{c.title}</label>
                <span className="font-code text-xs text-subtle">0–{c.maxPoints} points{c.minPoints != null ? ` · pass needs ${c.minPoints}` : ""}</span>
              </div>
              {c.description && <p className="m-0 text-sm text-muted">{c.description}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id={`points-${c.id}`}
                  name={`points:${c.id}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={c.maxPoints}
                  step={1}
                  required
                  className="input !w-28"
                  aria-invalid={bad || undefined}
                  aria-describedby={bad ? `points-err-${c.id}` : undefined}
                  onChange={(e) => setPoints((p) => ({ ...p, [c.id]: e.target.value === "" ? null : Number(e.target.value) }))}
                />
                <span className="text-sm text-muted">/ {c.maxPoints}</span>
                {bad && <span id={`points-err-${c.id}`} className="text-sm" style={{ color: "var(--error)" }}>Enter a whole number from 0 to {c.maxPoints}.</span>}
              </div>
              <div className="field">
                <label htmlFor={`feedback-${c.id}`} className="!text-sm !font-normal text-muted">Feedback on this criterion (optional)</label>
                <textarea id={`feedback-${c.id}`} name={`feedback:${c.id}`} className="input !min-h-[70px]" rows={2} maxLength={2000} />
              </div>
            </div>
          );
        })}
        <p className="m-0" aria-live="polite">
          Score: <b>{preview.awarded} / {preview.available}</b>
          {preview.percent != null ? <> = <b>{preview.percent}%</b> {preview.meetsPassMark ? <span style={{ color: "var(--success)" }}>(meets the {passMark}% pass mark)</span> : <span className="text-muted">(below the {passMark}% pass mark)</span>}</> : <span className="text-muted"> (score every criterion)</span>}
        </p>
      </fieldset>

      <div className="grid gap-4">
        <div className="field">
          <label htmlFor="feedback">Overall feedback</label>
          <textarea id="feedback" name="feedback" className="input" rows={4} maxLength={10000} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="strengths">Strengths</label>
          <textarea id="strengths" name="strengths" className="input" rows={3} maxLength={5000} />
        </div>
        <div className="field">
          <label htmlFor="improvements">Areas for improvement</label>
          <textarea id="improvements" name="improvements" className="input" rows={3} maxLength={5000} />
        </div>
        <div className="field">
          <label htmlFor="nextSteps">Recommended next steps</label>
          <textarea id="nextSteps" name="nextSteps" className="input" rows={3} maxLength={5000} value={nextSteps} onChange={(e) => setNextSteps(e.target.value)} />
        </div>
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-2 text-lg font-semibold">Outcome</legend>
        {OUTCOMES.map((o) => (
          <label key={o.value} className="option flex items-start gap-3">
            <input type="radio" name="outcome" value={o.value} required checked={outcome === o.value} onChange={() => setOutcome(o.value)} className="mt-1" />
            <span><b>{o.label}</b><span className="block text-sm text-muted">{o.help}</span></span>
          </label>
        ))}
      </fieldset>

      {problem && outcome && <p className="m-0 text-sm" style={{ color: "var(--error)" }} role="status">{problem}</p>}
      <div><SubmitButton pendingLabel="Saving review…" disabled={!!problem}>Submit review</SubmitButton></div>
      {state.status === "error" && (
        <div className="callout callout--error" role="alert">
          <strong>{state.conflict ? "This submission changed." : "The review wasn’t saved."}</strong> {state.message}
          {state.conflict && <> <a className="link" href={`/admin/reviews/${submissionId}`}>Reload the submission</a></>}
        </div>
      )}
      <p className="m-0 text-xs text-subtle">The learner sees the outcome, score, overall feedback, strengths, improvements, next steps and per-criterion feedback.</p>
    </form>
  );
}
