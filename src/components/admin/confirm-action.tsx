"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useId, useRef } from "react";

import type { ActionResult } from "@/server/admin/guard";

import { ActionMessage } from "./admin-form";

type Props = {
  action: (prev: ActionResult, formData: FormData) => Promise<ActionResult>;
  /** Hidden values sent with the request (ids, target status…). */
  values: Record<string, string>;
  label: string;
  /** Specific consequence, shown in the dialog (never a bare "Are you sure?"). */
  title: string;
  consequence: React.ReactNode;
  confirmLabel?: string;
  tone?: "primary" | "danger";
  /** Ask for a reason (sent as "reason"); min length is enforced on the server too. */
  reason?: { label: string; minLength: number };
  /** Extra fields rendered inside the dialog (e.g. a new name). */
  extra?: React.ReactNode;
  size?: "sm" | "md";
  disabled?: boolean;
  /** Skip the dialog for low-impact actions. */
  direct?: boolean;
};

/**
 * A consequential admin action behind an accessible confirmation dialog (native <dialog>:
 * focus is trapped and Escape cancels). The dialog states the specific effect.
 */
export function ConfirmAction({ action, values, label, title, consequence, confirmLabel, tone = "primary", reason, extra, size = "sm", disabled, direct }: Props) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" } as ActionResult);
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const id = useId();
  useEffect(() => {
    if (state.status === "success") {
      dialog.current?.close();
      if (state.redirectTo) router.push(state.redirectTo);
      else router.refresh();
    }
  }, [state, router]);
  const btn = `btn ${tone === "danger" ? "btn--ghost text-error" : "btn--primary"} ${size === "sm" ? "btn--sm" : ""}`;
  const fields = Object.entries(values).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);

  if (direct) {
    return (
      <form action={formAction} className="inline-grid gap-1">
        {fields}
        <button type="submit" className={btn} disabled={disabled || pending} aria-busy={pending}>{pending ? "Working…" : label}</button>
        <ActionMessage state={state} />
      </form>
    );
  }
  return (
    <div className="inline-grid gap-1">
      <button type="button" className={btn} disabled={disabled} onClick={() => dialog.current?.showModal()}>{label}</button>
      {state.status === "success" && <ActionMessage state={state} />}
      <dialog ref={dialog} aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`} className="card m-auto w-[min(560px,calc(100vw-32px))] p-6 backdrop:bg-black/40">
        <form action={formAction} className="grid gap-4">
          {fields}
          <h2 id={`${id}-t`} className="text-xl">{title}</h2>
          <div id={`${id}-d`} className="text-sm text-muted">{consequence}</div>
          {extra}
          {reason && (
            <div className="field">
              <label htmlFor={`${id}-r`}>{reason.label}</label>
              <textarea id={`${id}-r`} name="reason" className="input" rows={3} minLength={reason.minLength} maxLength={1000} required />
              <span className="hint">At least {reason.minLength} characters. Recorded in the audit log.</span>
            </div>
          )}
          {state.status === "error" && <ActionMessage state={state} />}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn btn--ghost" onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="submit" className={`btn ${tone === "danger" ? "btn--primary bg-[var(--error)]" : "btn--primary"}`} disabled={pending} aria-busy={pending}>
              {pending ? "Working…" : confirmLabel ?? label}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
