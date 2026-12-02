"use client";

import { SubmitButton } from "@/components/ui/submit-button";
import { saveProjectAction, saveProjectChildAction, saveReviewGuideAction } from "@/server/admin/project-actions";

import { AdminForm, CheckboxField, SelectField, TextArea, TextField } from "./admin-form";

type Opt = { value: string; label: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type P = Record<string, any>;

const TYPES: Opt[] = [
  { value: "excel", label: "Excel" }, { value: "power_bi", label: "Power BI" }, { value: "sql", label: "SQL" }, { value: "python", label: "Python" },
  { value: "data_engineering", label: "Data engineering" }, { value: "web_development", label: "Web development" }, { value: "cybersecurity", label: "Cybersecurity" }, { value: "cloud", label: "Cloud" }, { value: "ai", label: "AI" },
];

export function ProjectForm({ p, paths, lessons, defaultLesson, defaultPath }: { p?: P; paths: Opt[]; lessons: Opt[]; defaultLesson?: string; defaultPath?: string }) {
  return (
    <AdminForm action={saveProjectAction}>
      {p && <><input type="hidden" name="id" value={p.id} /><input type="hidden" name="_updated_at" value={p.updated_at} /></>}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField name="path_id" label="Learning path" required defaultValue={p?.path_id ?? defaultPath} options={paths} emptyLabel="Choose…" />
        <SelectField name="lesson_id" label="Project lesson" defaultValue={p?.lesson_id ?? defaultLesson} options={lessons} emptyLabel="Not attached yet"
          hint="A lesson completed by project. Passing the review completes it." />
        <SelectField name="kind" label="Kind" defaultValue={p?.kind ?? "practical"} options={[{ value: "practical", label: "Practical project" }, { value: "capstone", label: "Capstone" }]} />
        <SelectField name="project_type" label="Project type" defaultValue={p?.project_type ?? "excel"} options={TYPES} />
      </div>
      <TextField name="title" label="Title" required defaultValue={p?.title} maxLength={160} />
      <TextField name="slug" label="Slug" defaultValue={p?.slug} maxLength={80} placeholder="Generated from the title" hint="Used in /projects/<slug>." />
      {p?.status === "published" && <CheckboxField name="confirm_slug" label="I understand that changing the slug of a published project breaks existing links" />}
      <TextArea name="summary" label="Summary" defaultValue={p?.summary} rows={2} maxLength={600} />
      <TextArea name="learning_objectives" label="Learning objectives (one per line)" defaultValue={(p?.learning_objectives ?? []).join("\n")} rows={4} maxLength={4000} />
      <div className="grid gap-4 sm:grid-cols-4">
        <SelectField name="level" label="Difficulty" defaultValue={p?.level} emptyLabel="Not set" options={[{ value: "beginner", label: "Beginner" }, { value: "intermediate", label: "Intermediate" }, { value: "advanced", label: "Advanced" }]} />
        <TextField name="estimated_hours" label="Estimated hours" type="number" defaultValue={p?.estimated_hours} />
        <TextField name="estimated_hours_max" label="…up to (hours)" type="number" defaultValue={p?.estimated_hours_max} />
        <TextField name="pass_mark_percent" label="Pass mark (%)" type="number" required defaultValue={p?.pass_mark_percent ?? 70} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="max_submissions" label="Maximum submissions" type="number" defaultValue={p?.max_submissions} hint="Empty = unlimited" />
        <TextField name="dataset_version" label="Dataset version" defaultValue={p?.dataset_version} hint="Recorded on each submission, e.g. mzansi-commerce-capstone-v1. Upload a new version's files as new resources and change this; past submissions keep theirs." />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <CheckboxField name="required_for_completion" label="Required for path completion" defaultChecked={p?.required_for_completion ?? true} />
        <CheckboxField name="portfolio_eligible" label="Portfolio eligible" defaultChecked={p?.portfolio_eligible ?? false} />
      </div>
      <fieldset className="grid gap-3 rounded-[var(--radius-sm)] border border-line p-4">
        <legend className="px-1 font-semibold">Written answers</legend>
        <TextArea name="insight_prompt" label="Findings prompt" defaultValue={p?.insight_prompt} rows={2} maxLength={1000} />
        <div className="grid gap-3 sm:grid-cols-2"><CheckboxField name="insight_required" label="Findings required" defaultChecked={p?.insight_required ?? true} /><TextField name="insight_min_chars" label="Minimum characters" type="number" defaultValue={p?.insight_min_chars ?? 0} /></div>
        <TextArea name="recommendations_prompt" label="Recommendations prompt (optional)" defaultValue={p?.recommendations_prompt} rows={2} maxLength={1000} />
        <div className="grid gap-3 sm:grid-cols-2"><CheckboxField name="recommendations_required" label="Recommendations required" defaultChecked={p?.recommendations_required ?? false} /><TextField name="recommendations_min_chars" label="Minimum characters" type="number" defaultValue={p?.recommendations_min_chars ?? 0} /></div>
        <TextArea name="declaration_text" label="Learner declaration (required for a capstone)" defaultValue={p?.declaration_text} rows={2} maxLength={1000} hint="Learners must accept this before submitting; it is stored with each submission." />
      </fieldset>
      <div><SubmitButton pendingLabel="Saving…">{p ? "Save settings" : "Create project"}</SubmitButton></div>
    </AdminForm>
  );
}

type Kind = "requirement" | "deliverable" | "criterion" | "critical";

/** One child row form (add when `row` is undefined). */
export function ProjectChildForm({ kind, projectId, row, criteria }: { kind: Kind; projectId: string; row?: P; criteria?: Opt[] }) {
  return (
    <AdminForm action={saveProjectChildAction} className="grid gap-3">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="project_id" value={projectId} />
      {row && <input type="hidden" name="id" value={row.id} />}
      {kind === "requirement" && (
        <>
          <div className="grid gap-3 sm:grid-cols-[180px_1fr]"><TextField name="section" label="Section" defaultValue={row?.section ?? "Analysis"} maxLength={80} /><TextField name="title" label="Requirement" defaultValue={row?.title} maxLength={300} /></div>
          <TextArea name="description" label="Details (optional)" defaultValue={row?.description} rows={2} maxLength={2000} />
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField name="criterion_id" label="Assessed by rubric criterion" defaultValue={row?.criterion_id} options={criteria ?? []} emptyLabel="None" />
            <CheckboxField name="is_required" label="Required" defaultChecked={row?.is_required ?? true} />
          </div>
        </>
      )}
      {kind === "deliverable" && (
        <>
          <div className="grid gap-3 sm:grid-cols-[200px_1fr]"><TextField name="key" label="Key" defaultValue={row?.key} maxLength={40} hint="e.g. excel_workbook" /><TextField name="title" label="Title" defaultValue={row?.title} maxLength={160} /></div>
          <TextArea name="description" label="Description" defaultValue={row?.description} rows={2} maxLength={1000} />
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField name="allowed_extensions" label="File types" defaultValue={(row?.allowed_extensions ?? []).join(", ")} placeholder="xlsx, pdf" />
            <TextField name="max_size_mb" label="Max size (MB)" type="number" defaultValue={row ? Math.round(row.max_size_bytes / 1048576) : 20} />
            <TextField name="max_files" label="Max files" type="number" defaultValue={row?.max_files ?? 1} />
          </div>
          <CheckboxField name="is_required" label="Required to submit" defaultChecked={row?.is_required ?? true} />
        </>
      )}
      {kind === "criterion" && (
        <>
          <TextField name="title" label="Criterion" defaultValue={row?.title} maxLength={160} />
          <TextArea name="description" label="What reviewers look for" defaultValue={row?.description} rows={2} maxLength={2000} />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField name="max_points" label="Maximum points" type="number" defaultValue={row?.max_points ?? 10} />
            <TextField name="min_points" label="Minimum to pass (optional)" type="number" defaultValue={row?.min_points} hint="A pass needs at least this on this criterion." />
          </div>
        </>
      )}
      {kind === "critical" && (
        <>
          <TextField name="title" label="Critical requirement" defaultValue={row?.title} maxLength={300} hint="Reviewers must confirm it for a pass, whatever the score." />
          <TextArea name="description" label="Details (optional)" defaultValue={row?.description} rows={2} maxLength={1000} />
        </>
      )}
      <div><SubmitButton size="sm" variant={row ? "primary" : "ghost"} pendingLabel="Saving…">{row ? "Save" : "Add"}</SubmitButton></div>
    </AdminForm>
  );
}

export function ReviewGuideForm({ projectId, notes }: { projectId: string; notes?: string }) {
  return (
    <AdminForm action={saveReviewGuideAction}>
      <input type="hidden" name="project_id" value={projectId} />
      <TextArea name="notes" label="Reviewer guide (admins and reviewers only)" defaultValue={notes} rows={8} maxLength={20000} />
      <div><SubmitButton size="sm" pendingLabel="Saving…">Save guide</SubmitButton></div>
    </AdminForm>
  );
}
