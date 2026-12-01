"use client";

import { useActionState } from "react";

import { SubmitButton } from "@/components/ui/submit-button";
import { saveReflectionAction, type FormState } from "@/server/projects/actions";

/** Optional reflection after passing. Private to the learner (and reviewers). */
export function ReflectionForm({ submissionId, projectSlug, initial }: { submissionId: string; projectSlug: string; initial: string }) {
  const [state, action] = useActionState<FormState | { status: "saved" }, FormData>(saveReflectionAction, { status: "idle" });
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="submissionId" value={submissionId} />
      <input type="hidden" name="projectSlug" value={projectSlug} />
      <div className="field">
        <label htmlFor="reflection">Reflection (optional)</label>
        <span className="hint" id="reflection-hint">What did you learn? What would you do differently next time? This is just for you.</span>
        <textarea id="reflection" name="reflection" className="input" rows={4} maxLength={5000} defaultValue={initial} aria-describedby="reflection-hint" />
      </div>
      <div><SubmitButton variant="ghost" pendingLabel="Saving…">Save reflection</SubmitButton></div>
      {state.status === "saved" && <p className="m-0 text-sm" role="status" style={{ color: "var(--success)" }}>Reflection saved.</p>}
      {state.status === "error" && <p className="callout callout--error m-0" role="alert">{state.message}</p>}
    </form>
  );
}
