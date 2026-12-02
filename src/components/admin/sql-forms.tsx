"use client";

import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useState } from "react";

import { SubmitButton } from "@/components/ui/submit-button";
import { SQL_CATEGORY_LABELS } from "@/lib/sql/types";
import type { ActionResult } from "@/server/admin/guard";
import { saveChallengeAction, saveHintAction, saveValidationAction } from "@/server/admin/sql-actions";

import { ActionMessage, AdminForm, CheckboxField, SelectField, TextArea, TextField, useUnsavedChanges } from "./admin-form";

type Opt = { value: string; label: string };

export function ChallengeForm({ c, lessons, datasets, defaultLesson }: {
  c?: { id: string; slug: string | null; title: string; status: string; lesson_id: string | null; dataset_id: string | null; level: string | null; category: string | null; starter_code: string | null;
    required_for_completion: boolean; max_attempts: number | null; solution_reveal: string; updated_at: string };
  lessons: Opt[]; datasets: Opt[]; defaultLesson?: string;
}) {
  return (
    <AdminForm action={saveChallengeAction}>
      {c && <><input type="hidden" name="id" value={c.id} /><input type="hidden" name="_updated_at" value={c.updated_at} /></>}
      <SelectField name="lesson_id" label="Lesson" required defaultValue={c?.lesson_id ?? defaultLesson} options={lessons} emptyLabel="Choose…" hint="Usually a lesson completed by SQL challenge." />
      <TextField name="title" label="Title" required defaultValue={c?.title} maxLength={160} />
      <TextField name="slug" label="Slug" defaultValue={c?.slug} maxLength={80} placeholder="Generated from the title" />
      {c?.status === "published" && <CheckboxField name="confirm_slug" label="I understand that changing the slug of a published challenge breaks existing links" />}
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField name="dataset_id" label="Training dataset (version)" required defaultValue={c?.dataset_id} options={datasets} emptyLabel="Choose…" />
        <SelectField name="level" label="Difficulty" defaultValue={c?.level} emptyLabel="Not set" options={[{ value: "beginner", label: "Beginner" }, { value: "intermediate", label: "Intermediate" }, { value: "advanced", label: "Advanced" }]} />
        <SelectField name="category" label="Skill" defaultValue={c?.category} emptyLabel="Not set" options={Object.entries(SQL_CATEGORY_LABELS).map(([value, label]) => ({ value, label }))} />
      </div>
      <TextArea name="starter_code" label="Starter SQL (shown to learners)" defaultValue={c?.starter_code} rows={4} maxLength={5000} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="max_attempts" label="Maximum attempts" type="number" defaultValue={c?.max_attempts} hint="Empty = unlimited" />
        <SelectField name="solution_reveal" label="Model answer" defaultValue={c?.solution_reveal ?? "after_pass"} options={[{ value: "after_pass", label: "Shown after the learner passes" }, { value: "never", label: "Never shown" }]} />
      </div>
      <CheckboxField name="required_for_completion" label="Required to complete the lesson" defaultChecked={c?.required_for_completion ?? true} />
      <div><SubmitButton pendingLabel="Saving…">{c ? "Save details" : "Create challenge"}</SubmitButton></div>
    </AdminForm>
  );
}

type Preview = { columns: string[]; rows: (string | number | null)[][]; total: number; datasetLabel: string; sample: { passed: boolean; message: string } | null };

/** The protected validation: model query, comparison rules, test run and save. */
export function ValidationForm({ exerciseId, s }: {
  exerciseId: string;
  s: { solution: string; order_matters: boolean; column_match: string; allow_extra_columns: boolean; numeric_tolerance: number; case_sensitive: boolean; ignore_duplicates: boolean; explanation: string | null } | null;
}) {
  const [dirty, setDirty] = useState(false);
  const [state, action, pending] = useActionState(async (prev: ActionResult, fd: FormData) => {
    const r = await saveValidationAction(prev, fd);
    if (r.status === "success" && r.message?.startsWith("Validation saved")) setDirty(false);
    return r;
  }, { status: "idle" } as ActionResult);
  const router = useRouter();
  useUnsavedChanges(dirty);
  useEffect(() => {
    if (state.status === "success" && state.message?.startsWith("Validation saved")) router.refresh();
  }, [state, router]);
  const preview = state.status === "success" ? (state.data as Preview | undefined) : undefined;
  const err = (k: string) => (state.status === "error" ? state.fieldErrors?.[k] : undefined);
  return (
    <form className="grid gap-4" onChange={() => setDirty(true)} onSubmit={(e) => {
      e.preventDefault();
      if (pending) return;
      const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
      startTransition(() => action(fd));
    }}>
      <input type="hidden" name="exercise_id" value={exerciseId} />
      <div className="field">
        <label htmlFor="v-sol">Model query (protected: never sent to learners)</label>
        <textarea id="v-sol" name="solution" className="input font-code text-sm" rows={6} defaultValue={s?.solution ?? ""} aria-invalid={!!err("solution")} aria-describedby="v-sol-e" />
        {err("solution") && <span id="v-sol-e" className="field-error" role="alert">{err("solution")}</span>}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex items-center gap-2"><input type="checkbox" name="order_matters" defaultChecked={s?.order_matters ?? false} className="h-4 w-4" /> Row order must match (only if the task asks for sorting)</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="allow_extra_columns" defaultChecked={s?.allow_extra_columns ?? false} className="h-4 w-4" /> Allow extra columns</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="case_sensitive" defaultChecked={s?.case_sensitive ?? true} className="h-4 w-4" /> Text comparison is case-sensitive</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="ignore_duplicates" defaultChecked={s?.ignore_duplicates ?? false} className="h-4 w-4" /> Ignore duplicate rows</label>
      </div>
      {err("order_matters") && <p className="field-error" role="alert">{err("order_matters")}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="field"><label htmlFor="v-cm">Match columns by</label>
          <select id="v-cm" name="column_match" className="input" defaultValue={s?.column_match ?? "names"}><option value="names">Name (aliases matter)</option><option value="position">Position (any names)</option></select></div>
        <div className="field"><label htmlFor="v-tol">Numeric tolerance</label><input id="v-tol" name="numeric_tolerance" type="number" step="any" min={0} max={1} className="input" defaultValue={s?.numeric_tolerance ?? 0.005} /></div>
      </div>
      <div className="field"><label htmlFor="v-exp">Explanation (shown with the model answer)</label><textarea id="v-exp" name="explanation" className="input" rows={2} defaultValue={s?.explanation ?? ""} /></div>
      <div className="field"><label htmlFor="v-sample">Try a learner answer (optional)</label>
        <textarea id="v-sample" name="sample_answer" className="input font-code text-sm" rows={3} placeholder="SELECT …" /><span className="hint">Graded exactly like the real grader, against the result of the model query.</span></div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="intent" value="test" className="btn btn--ghost" disabled={pending}>{pending ? "Running…" : "Test model query"}</button>
        <button type="submit" name="intent" value="save" className="btn btn--primary" disabled={pending}>{pending ? "Running…" : "Test and save validation"}</button>
      </div>
      <ActionMessage state={state} />
      {preview && (
        <div className="grid gap-2" aria-label="Expected result preview">
          {preview.sample && <p className={`text-sm ${preview.sample.passed ? "text-success" : "text-error"}`}><b>Sample answer: {preview.sample.passed ? "passes" : "doesn't pass"}.</b> {preview.sample.message}</p>}
          <p className="text-xs text-muted">Expected result on {preview.datasetLabel}: first {Math.min(10, preview.total)} of {preview.total} rows.</p>
          <div className="table-wrap" tabIndex={0}>
            <table className="data"><caption className="sr-only">Expected result</caption>
              <thead><tr>{preview.columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
              <tbody>{preview.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v === null ? <i className="text-subtle">NULL</i> : String(v)}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </div>
      )}
    </form>
  );
}

export function HintForm({ exerciseId, hint }: { exerciseId: string; hint?: { id: string; hint_text: string } }) {
  return (
    <AdminForm action={saveHintAction} className="grid gap-2">
      <input type="hidden" name="exercise_id" value={exerciseId} />
      {hint && <input type="hidden" name="id" value={hint.id} />}
      <TextArea name="hint_text" label={hint ? "Edit hint" : "New hint"} defaultValue={hint?.hint_text} rows={2} maxLength={1000} />
      <div><SubmitButton size="sm" variant="ghost" pendingLabel="Saving…">{hint ? "Save hint" : "Add hint"}</SubmitButton></div>
    </AdminForm>
  );
}

export function ActionStatus({ state }: { state: ActionResult }) {
  return <ActionMessage state={state} />;
}
