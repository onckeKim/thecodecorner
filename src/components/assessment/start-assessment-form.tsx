"use client";

import { useActionState } from "react";

import { Callout } from "@/components/ui/callout";
import { SubmitButton } from "@/components/ui/submit-button";
import { startAssessmentAction, type StartAssessmentState } from "@/server/assessment/actions";

const initial: StartAssessmentState = { status: "idle" };

type Props = {
  assessmentId: string;
  pathSlug: string;
  courseSlug: string;
  moduleSlug: string;
  lessonSlug: string;
  label: string;
  variant?: "primary" | "ghost";
};

/** Starts (or resumes) an attempt on the server, then opens it. */
export function StartAssessmentForm({ assessmentId, pathSlug, courseSlug, moduleSlug, lessonSlug, label, variant = "primary" }: Props) {
  const [state, action] = useActionState(startAssessmentAction, initial);
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="assessmentId" value={assessmentId} />
      <input type="hidden" name="pathSlug" value={pathSlug} />
      <input type="hidden" name="courseSlug" value={courseSlug} />
      <input type="hidden" name="moduleSlug" value={moduleSlug} />
      <input type="hidden" name="lessonSlug" value={lessonSlug} />
      {state.status === "error" && <Callout variant="error" role="alert">{state.message}</Callout>}
      <div>
        <SubmitButton variant={variant} pendingLabel="Preparing your attempt…">{label}</SubmitButton>
      </div>
    </form>
  );
}
