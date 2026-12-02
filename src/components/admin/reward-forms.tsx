"use client";

import { useState } from "react";

import { SubmitButton } from "@/components/ui/submit-button";
import { saveAchievementAction, saveLevelsAction, saveXpRuleAction } from "@/server/admin/reward-actions";

import { AdminForm, CheckboxField, SelectField, TextArea, TextField } from "./admin-form";

const EVENT_LABELS: Record<string, string> = {
  lesson_completed: "Reading lessons completed", quiz_passed: "Required quizzes passed", sql_challenge_passed: "SQL challenges passed", module_completed: "Modules completed",
  course_completed: "Courses completed", project_passed: "Practical projects passed", capstone_passed: "Capstones passed", path_completed: "Learning paths completed",
};
export const ACTIVITY_LABELS = EVENT_LABELS;

export function XpRuleForm({ rule }: { rule: { id: string; activity_type: string; xp_amount: number; enabled: boolean; description: string; updated_at: string } }) {
  return (
    <AdminForm action={saveXpRuleAction} className="grid gap-3 sm:grid-cols-[1fr_120px_auto_auto] sm:items-end">
      <input type="hidden" name="id" value={rule.id} />
      <input type="hidden" name="_updated_at" value={rule.updated_at} />
      <TextField name="description" label={EVENT_LABELS[rule.activity_type] ?? rule.activity_type} defaultValue={rule.description} maxLength={200} />
      <TextField name="xp_amount" label="XP" type="number" defaultValue={rule.xp_amount} />
      <CheckboxField name="enabled" label="Enabled" defaultChecked={rule.enabled} />
      <div><SubmitButton size="sm" pendingLabel="Saving…">Save</SubmitButton></div>
    </AdminForm>
  );
}

export function LevelsForm({ levels }: { levels: { level: number; title: string; min_xp: number }[] }) {
  const [rows, setRows] = useState(levels.length);
  return (
    <AdminForm action={saveLevelsAction}>
      <div className="grid gap-2">
        <div className="grid grid-cols-[60px_1fr_140px] gap-2 text-xs font-semibold text-muted"><span>Level</span><span>Title</span><span>Minimum XP</span></div>
        {Array.from({ length: rows }).map((_, i) => {
          const l = levels[i];
          return (
            <div key={i} className="grid grid-cols-[60px_1fr_140px] items-center gap-2">
              <span className="font-code">{i + 1}</span>
              <input className="input" name={`title_${i + 1}`} defaultValue={l?.title ?? ""} maxLength={60} aria-label={`Level ${i + 1} title`} />
              <input className="input" name={`min_${i + 1}`} type="number" min={0} step={1} defaultValue={l?.min_xp ?? ""} aria-label={`Level ${i + 1} minimum XP`} readOnly={i === 0} />
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted">Level 1 always starts at 0 XP and each level needs more XP than the one before. Leave the last rows empty to remove levels. Titles are motivational, not qualifications.</p>
      <div className="flex flex-wrap gap-2">
        {rows < 30 && <button type="button" className="btn btn--ghost btn--sm" onClick={() => setRows((r) => r + 1)}>Add level</button>}
        <SubmitButton pendingLabel="Saving…">Save levels</SubmitButton>
      </div>
    </AdminForm>
  );
}

export function AchievementForm({ a, scopes }: { a?: { id: string; title: string; slug: string; description: string | null; icon: string | null; category: string; badge_reference: string | null; criteria: Record<string, unknown>; updated_at: string }; scopes: { value: string; label: string }[] }) {
  const c = (a?.criteria ?? {}) as { type?: string; event?: string; threshold?: number; project?: string; course?: string; path?: string };
  const [type, setType] = useState(c.type ?? "event_count");
  const scope = c.project ? `project:${c.project}` : c.course ? `course:${c.course}` : c.path ? `path:${c.path}` : "";
  return (
    <AdminForm action={saveAchievementAction}>
      {a && <><input type="hidden" name="id" value={a.id} /><input type="hidden" name="_updated_at" value={a.updated_at} /></>}
      <div className="grid gap-4 sm:grid-cols-[1fr_100px]">
        <TextField name="title" label="Name" required defaultValue={a?.title} maxLength={80} />
        <TextField name="icon" label="Icon (emoji)" defaultValue={a?.icon} maxLength={8} />
      </div>
      <TextArea name="description" label="Description (what the learner did)" defaultValue={a?.description} rows={2} maxLength={300} />
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField name="category" label="Category" defaultValue={a?.category ?? "Learning"} options={["Learning", "Assessments", "SQL", "Projects", "Consistency", "Milestones"].map((x) => ({ value: x, label: x }))} />
        <TextField name="slug" label="Slug" defaultValue={a?.slug} maxLength={80} placeholder="From the name" />
        <TextField name="badge_reference" label="Badge reference" defaultValue={a?.badge_reference} maxLength={80} hint="Identifier for the badge artwork (defaults to the slug)." />
      </div>
      <fieldset className="grid gap-3 rounded-[var(--radius-sm)] border border-line p-4">
        <legend className="px-1 font-semibold">Criteria (structured, checked against completion records)</legend>
        <div className="field">
          <label htmlFor="f-criteria_type">Type</label>
          <select id="f-criteria_type" name="criteria_type" className="input" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="event_count">Count of completions</option><option value="streak_days">Learning streak (days)</option><option value="active_days_in_week">Active days in one week</option>
          </select>
        </div>
        {type === "event_count" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField name="event" label="Count" defaultValue={c.event} options={Object.entries(EVENT_LABELS).map(([value, label]) => ({ value, label }))} emptyLabel="Choose…" />
            <SelectField name="scope" label="Only for (optional)" defaultValue={scope} options={scopes} emptyLabel="Any" hint="e.g. a specific project or course." />
          </div>
        )}
        <TextField name="threshold" label={type === "event_count" ? "How many" : type === "streak_days" ? "Days in a row (2–365)" : "Active days in one week (2–7)"} type="number" defaultValue={c.threshold ?? 1} />
      </fieldset>
      <div><SubmitButton pendingLabel="Saving…">{a ? "Save achievement" : "Create achievement"}</SubmitButton></div>
    </AdminForm>
  );
}
