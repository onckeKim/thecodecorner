"use client";

import { useState } from "react";

import { SubmitButton } from "@/components/ui/submit-button";
import { saveAssessmentAction, saveQuestionAction } from "@/server/admin/assessment-actions";
import type { AdminQuestion } from "@/server/admin/assessments";

import { AdminForm, CheckboxField, SelectField, TextArea, TextField, useFieldError } from "./admin-form";

type Opt = { value: string; label: string };

export function AssessmentForm({ a, lessons, defaultLesson }: {
  a?: { id: string; title: string; description: string | null; assessment_type: string; lesson_id: string | null; pass_mark_percent: number; max_attempts: number | null; time_limit_seconds: number | null;
    shuffle_questions: boolean; shuffle_answers: boolean; show_answers_after_submission: boolean; show_explanations: boolean; required_for_completion: boolean; updated_at: string };
  lessons: Opt[]; defaultLesson?: string;
}) {
  return (
    <AdminForm action={saveAssessmentAction}>
      {a && <><input type="hidden" name="id" value={a.id} /><input type="hidden" name="_updated_at" value={a.updated_at} /></>}
      <SelectField name="lesson_id" label="Lesson" required defaultValue={a?.lesson_id ?? defaultLesson} options={lessons} emptyLabel="Choose…"
        hint="Assessments are attached to a lesson. If that lesson is completed by assessment, passing this completes it." />
      <TextField name="title" label="Title" required defaultValue={a?.title} maxLength={160} />
      <TextArea name="description" label="Description" defaultValue={a?.description} rows={2} maxLength={2000} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SelectField name="assessment_type" label="Type" defaultValue={a?.assessment_type ?? "quiz"} options={[
          { value: "quiz", label: "Quiz" }, { value: "knowledge_check", label: "Knowledge check" }, { value: "module_assessment", label: "Module assessment" }, { value: "course_assessment", label: "Course assessment" },
        ]} />
        <TextField name="pass_mark_percent" label="Pass mark (%)" type="number" required defaultValue={a?.pass_mark_percent ?? 70} hint="1–100" />
        <TextField name="max_attempts" label="Maximum attempts" type="number" defaultValue={a?.max_attempts} hint="Empty = unlimited" />
        <TextField name="time_limit_minutes" label="Time limit (minutes)" type="number" defaultValue={a?.time_limit_seconds ? Math.round(a.time_limit_seconds / 60) : null} hint="Empty = untimed" />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <CheckboxField name="required_for_completion" label="Required (passing counts towards completion and XP)" defaultChecked={a?.required_for_completion ?? true} />
        <CheckboxField name="shuffle_questions" label="Shuffle question order for each attempt" defaultChecked={a?.shuffle_questions ?? false} />
        <CheckboxField name="shuffle_answers" label="Shuffle answer options" defaultChecked={a?.shuffle_answers ?? false} />
        <CheckboxField name="show_answers_after_submission" label="Show correct answers after submitting" defaultChecked={a?.show_answers_after_submission ?? true} />
        <CheckboxField name="show_explanations" label="Show explanations after submitting" defaultChecked={a?.show_explanations ?? true} />
      </div>
      <div><SubmitButton pendingLabel="Saving…">{a ? "Save settings" : "Create assessment"}</SubmitButton></div>
    </AdminForm>
  );
}

const TYPE_HELP: Record<string, string> = {
  single_choice: "Learners pick one option. Mark exactly one option correct.",
  multiple_choice: "Learners pick every correct option. Mark at least one correct.",
  true_false: "A statement that is either true or false.",
  short_answer: "Learners type an answer, compared with your accepted answers (spaces trimmed).",
};

export function QuestionForm({ assessmentId, q }: { assessmentId: string; q?: AdminQuestion }) {
  const [type, setType] = useState(q?.question_type ?? "single_choice");
  const initial = (q?.options ?? []).filter(() => type !== "true_false");
  const [rows, setRows] = useState(Math.max(4, initial.length + 1));
  const correct = new Set(q?.key?.correct_option_ids ?? []);
  const tfCorrect = q?.question_type === "true_false" ? (q.options.find((o) => correct.has(o.id))?.option_text.toLowerCase() ?? undefined) : undefined;
  return (
    <AdminForm action={saveQuestionAction}>
      <input type="hidden" name="assessment_id" value={assessmentId} />
      {q && <><input type="hidden" name="id" value={q.id} /><input type="hidden" name="_updated_at" value={q.updated_at} /></>}
      <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
        <div className="field">
          <label htmlFor="f-question_type">Question type</label>
          <select id="f-question_type" name="question_type" className="input" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="single_choice">Single choice</option><option value="multiple_choice">Multiple response</option><option value="true_false">True / false</option><option value="short_answer">Short answer</option>
          </select>
          <span className="hint">{TYPE_HELP[type]}</span>
        </div>
        <TextField name="points" label="Points" type="number" required defaultValue={q?.points ?? 1} />
      </div>
      <TextArea name="prompt" label="Question" required defaultValue={q?.prompt} rows={3} maxLength={2000} />
      <details className="grid gap-3" open={!!q?.code?.code}>
        <summary className="cursor-pointer text-sm font-semibold">Code sample (optional)</summary>
        <div className="mt-3 grid gap-3">
          <SelectField name="code_language" label="Language" defaultValue={q?.code?.language ?? "sql"} options={["sql", "dax", "excel", "python", "text"].map((l) => ({ value: l, label: l.toUpperCase() }))} />
          <TextArea name="code" label="Code" defaultValue={q?.code?.code ?? ""} rows={5} maxLength={5000} />
        </div>
      </details>

      {(type === "single_choice" || type === "multiple_choice") && <OptionsFieldset type={type} initial={initial} correct={correct} rows={rows} addRow={() => setRows((r) => r + 1)} />}
      {type === "true_false" && (
        <SelectField name="tf_correct" label="The statement is…" required defaultValue={tfCorrect} options={[{ value: "true", label: "True" }, { value: "false", label: "False" }]} emptyLabel="Choose…" />
      )}
      {type === "short_answer" && (
        <div className="grid gap-3">
          <TextArea name="accepted_answers" label="Accepted answers (one per line)" defaultValue={q?.key?.accepted_answers.join("\n") ?? ""} rows={3} maxLength={2000} />
          <CheckboxField name="case_sensitive" label="Case-sensitive" defaultChecked={q?.key?.case_sensitive ?? false} />
        </div>
      )}
      <TextArea name="explanation" label="Explanation (shown after submitting, if enabled)" defaultValue={q?.key?.explanation ?? ""} rows={2} maxLength={2000} />
      <TextField name="hint" label="Hint (optional)" defaultValue={q?.hint} maxLength={500} />
      <CheckboxField name="is_active" label="Active (included in attempts)" defaultChecked={q?.is_active ?? true} />
      <div><SubmitButton pendingLabel="Saving…">{q ? "Save question" : "Add question"}</SubmitButton></div>
    </AdminForm>
  );
}

function OptionsFieldset({ type, initial, correct, rows, addRow }: { type: string; initial: AdminQuestion["options"]; correct: Set<string>; rows: number; addRow: () => void }) {
  const optError = useFieldError("option_text_0");
  return (
    <fieldset className="grid gap-2">
          <legend className="mb-1 font-semibold">Answer options</legend>
          {optError && <p className="text-sm text-error" role="alert">{optError}</p>}
          {Array.from({ length: rows }).map((_, i) => {
            const o = initial[i];
            return (
              <div key={i} className="grid grid-cols-[auto_1fr] items-center gap-2">
                {type === "single_choice" ? (
                  <input key={`r${i}`} type="radio" name="single_correct" value={String(i)} defaultChecked={!!o && correct.has(o.id)} aria-label={`Option ${i + 1} is correct`} className="h-4 w-4" />
                ) : (
                  <input key={`c${i}`} type="checkbox" name={`option_correct_${i}`} value="on" defaultChecked={!!o && correct.has(o.id)} aria-label={`Option ${i + 1} is correct`} className="h-4 w-4" />
                )}
                <input type="hidden" name={`option_id_${i}`} value={o?.id ?? ""} />
                <input className="input" name={`option_text_${i}`} defaultValue={o?.option_text ?? ""} maxLength={500} aria-label={`Option ${i + 1}`} placeholder={`Option ${i + 1}`} />
              </div>
            );
          })}
          <p className="text-xs text-muted">Tick the correct option{type === "multiple_choice" ? "s" : ""}. Empty rows are ignored.</p>
          {rows < 10 && <div><button type="button" className="btn btn--ghost btn--sm" onClick={() => addRow()}>Add another option</button></div>}
        </fieldset>
  );
}
