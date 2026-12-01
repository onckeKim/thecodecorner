"use client";

import { useActionState } from "react";

import { SubmitButton } from "@/components/ui/submit-button";
import { startProjectAction, type FormState } from "@/server/projects/actions";

/** Starts (or reopens) the learner's draft for a project. */
export function StartProjectForm({ projectId, projectSlug, label, variant = "primary" }: { projectId: string; projectSlug: string; label: string; variant?: "primary" | "ghost" }) {
  const [state, action] = useActionState<FormState, FormData>(startProjectAction, { status: "idle" });
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="projectSlug" value={projectSlug} />
      <div>
        <SubmitButton variant={variant} pendingLabel="Opening…">{label}</SubmitButton>
      </div>
      {state.status === "error" && <p className="callout callout--error m-0" role="alert">{state.message}</p>}
    </form>
  );
}
