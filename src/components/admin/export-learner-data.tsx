"use client";

import { startTransition, useActionState, useEffect, useId } from "react";

import type { ActionResult } from "@/server/admin/guard";
import { exportLearnerDataAction } from "@/server/admin/learner-actions";

import { ActionMessage } from "./admin-form";

/** Exports a learner's stored data as JSON for an access request (reason required, audited). */
export function ExportLearnerData({ userId }: { userId: string }) {
  const id = useId();
  const [state, action, pending] = useActionState(exportLearnerDataAction, { status: "idle" } as ActionResult);
  useEffect(() => {
    const d = state.status === "success" ? (state.data as { json: string; filename: string } | undefined) : undefined;
    if (!d) return;
    const url = URL.createObjectURL(new Blob([d.json], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = d.filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [state]);
  return (
    <details className="grid gap-2">
      <summary className="cursor-pointer text-sm font-semibold">Export this learner’s data (privacy access request)</summary>
      <form
        className="mt-3 grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (pending) return;
          const fd = new FormData(e.currentTarget);
          startTransition(() => action(fd));
        }}
      >
        <input type="hidden" name="user_id" value={userId} />
        <div className="field">
          <label htmlFor={`${id}-reason`}>Reason (recorded in the audit log)</label>
          <textarea id={`${id}-reason`} name="reason" className="input" rows={2} required minLength={10} maxLength={1000} aria-describedby={`${id}-hint`} />
          <span id={`${id}-hint`} className="hint">For example the date and reference of the learner’s request. The file contains personal information: store and send it securely.</span>
        </div>
        <div><button type="submit" className="btn btn--ghost btn--sm" disabled={pending} aria-busy={pending}>{pending ? "Preparing…" : "Download JSON export"}</button></div>
        <ActionMessage state={state} />
      </form>
    </details>
  );
}
