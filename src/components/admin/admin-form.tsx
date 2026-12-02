"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, startTransition, useActionState, useContext, useEffect, useRef, useState } from "react";

import { FormPendingContext } from "@/components/ui/form-pending";

import { Callout } from "@/components/ui/callout";
import type { ActionResult } from "@/server/admin/guard";

type Action = (prev: ActionResult, formData: FormData) => Promise<ActionResult>;
const ErrorsContext = createContext<Record<string, string>>({});
export const useFieldError = (name: string) => useContext(ErrorsContext)[name];

/** Warns before leaving the page while `dirty` (browser navigation and in-app links). */
export function useUnsavedChanges(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download") || e.defaultPrevented) return;
      if (!window.confirm("You have unsaved changes. Leave this page and discard them?")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);
}

/**
 * Admin form: server action + accessible result message + field errors + unsaved-changes
 * warning. Validation happens on the server; client attributes are only conveniences.
 * Double submission is prevented while a save is in progress.
 */
export function AdminForm({
  action,
  children,
  className,
  successRefresh = true,
  resetDirtyOnSuccess = true,
  id,
}: {
  action: Action;
  children: React.ReactNode;
  className?: string;
  successRefresh?: boolean;
  resetDirtyOnSuccess?: boolean;
  id?: string;
}) {
  const [dirty, setDirty] = useState(false);
  const [state, formAction, pending] = useActionState(async (prev: ActionResult, fd: FormData) => {
    const r = await action(prev, fd);
    if (r.status === "success" && resetDirtyOnSuccess) setDirty(false);
    return r;
  }, { status: "idle" } as ActionResult);
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  useUnsavedChanges(dirty);

  useEffect(() => {
    if (state.status !== "success") return;
    if (state.redirectTo) router.push(state.redirectTo);
    else if (successRefresh) router.refresh();
  }, [state, router, successRefresh]);

  useEffect(() => {
    if (state.status === "error" && state.fieldErrors) {
      const first = Object.keys(state.fieldErrors)[0];
      const el = first ? ref.current?.querySelector<HTMLElement>(`[name="${first}"]`) : null;
      el?.focus();
    }
  }, [state]);

  return (
    <ErrorsContext.Provider value={state.status === "error" ? state.fieldErrors ?? {} : {}}>
      <FormPendingContext.Provider value={pending}>
        {/* Submitted via onSubmit (not the form action prop) so React doesn't reset the fields:
            after a validation error the admin's input stays in place. */}
        <form ref={ref} id={id} onSubmit={(e) => {
          e.preventDefault();
          if (pending) return;
          const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
          startTransition(() => formAction(fd));
        }} onChange={() => setDirty(true)} onInput={() => setDirty(true)} className={className ?? "grid gap-5"} noValidate aria-busy={pending}>
          {children}
          <ActionMessage state={state} />
        </form>
      </FormPendingContext.Provider>
    </ErrorsContext.Provider>
  );
}

export function ActionMessage({ state }: { state: ActionResult }) {
  if (state.status === "idle" || !state.message) return null;
  if (state.conflict) {
    return (
      <Callout variant="error" role="alert" title="Someone else changed this.">
        {state.message} <Link className="link" href="" onClick={(e) => { e.preventDefault(); window.location.reload(); }}>Reload the latest version</Link>
      </Callout>
    );
  }
  const details = state.status === "error" && state.fieldErrors ? [...new Set(Object.values(state.fieldErrors))] : [];
  return (
    <Callout variant={state.status === "success" ? "success" : "error"} role={state.status === "success" ? "status" : "alert"}>
      {state.message}
      {details.length > 1 && <ul className="mt-1 list-disc pl-5 text-sm">{details.map((d) => <li key={d}>{d}</li>)}</ul>}
    </Callout>
  );
}

type FieldBase = { name: string; label: string; hint?: string; required?: boolean; className?: string };

function useIds(name: string) {
  const error = useFieldError(name);
  const id = `f-${name}`;
  return { id, error, describedBy: [error ? `${id}-error` : null, `${id}-hint`].filter(Boolean).join(" ") };
}

function Wrapper({ id, label, hint, error, required, className, children }: { id: string; label: string; hint?: string; error?: string; required?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <div className={`field ${className ?? ""}`}>
      <label htmlFor={id}>{label}{required && <span aria-hidden="true" className="text-error"> *</span>}</label>
      {children}
      {hint && <span id={`${id}-hint`} className="hint">{hint}</span>}
      {error && <span id={`${id}-error`} className="field-error" role="alert">{error}</span>}
    </div>
  );
}

export function TextField({ name, label, hint, required, className, defaultValue, maxLength, placeholder, type = "text", pattern }: FieldBase & { defaultValue?: string | number | null; maxLength?: number; placeholder?: string; type?: "text" | "url" | "email" | "number"; pattern?: string }) {
  const { id, error, describedBy } = useIds(name);
  return (
    <Wrapper id={id} label={label} hint={hint} error={error} required={required} className={className}>
      <input id={id} name={name} type={type} className="input" defaultValue={defaultValue ?? ""} maxLength={maxLength} placeholder={placeholder}
        aria-invalid={!!error} aria-describedby={describedBy} required={required} pattern={pattern} step={type === "number" ? "any" : undefined} />
    </Wrapper>
  );
}

export function TextArea({ name, label, hint, required, className, defaultValue, rows = 4, maxLength }: FieldBase & { defaultValue?: string | null; rows?: number; maxLength?: number }) {
  const { id, error, describedBy } = useIds(name);
  return (
    <Wrapper id={id} label={label} hint={hint} error={error} required={required} className={className}>
      <textarea id={id} name={name} className="input" rows={rows} defaultValue={defaultValue ?? ""} maxLength={maxLength} aria-invalid={!!error} aria-describedby={describedBy} required={required} />
    </Wrapper>
  );
}

export function SelectField({ name, label, hint, required, className, defaultValue, options, emptyLabel }: FieldBase & { defaultValue?: string | null; options: { value: string; label: string }[]; emptyLabel?: string }) {
  const { id, error, describedBy } = useIds(name);
  return (
    <Wrapper id={id} label={label} hint={hint} error={error} required={required} className={className}>
      <select id={id} name={name} className="input" defaultValue={defaultValue ?? ""} aria-invalid={!!error} aria-describedby={describedBy} required={required}>
        {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Wrapper>
  );
}

export function CheckboxField({ name, label, hint, defaultChecked, className }: Omit<FieldBase, "required"> & { defaultChecked?: boolean }) {
  const { id, error, describedBy } = useIds(name);
  return (
    <div className={`field ${className ?? ""}`}>
      <label htmlFor={id} className="flex items-center gap-2 font-normal">
        <input id={id} type="checkbox" name={name} value="on" defaultChecked={defaultChecked} aria-describedby={describedBy} className="h-4 w-4" />
        <span className="font-semibold">{label}</span>
      </label>
      {hint && <span id={`${id}-hint`} className="hint">{hint}</span>}
      {error && <span id={`${id}-error`} className="field-error" role="alert">{error}</span>}
    </div>
  );
}
