"use client";

import { useActionState } from "react";

import { SubmitButton } from "@/components/ui/submit-button";
import { startReviewAction, type ReviewFormState } from "@/server/projects/review-actions";

export function StartReviewForm({ submissionId }: { submissionId: string }) {
  const [state, action] = useActionState<ReviewFormState, FormData>(startReviewAction, { status: "idle" });
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="submissionId" value={submissionId} />
      <div><SubmitButton pendingLabel="Starting…">Start review</SubmitButton></div>
      {state.status === "error" && <p className="callout callout--error m-0" role="alert">{state.message}</p>}
    </form>
  );
}
