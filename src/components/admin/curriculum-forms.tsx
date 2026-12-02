"use client";

import { SubmitButton } from "@/components/ui/submit-button";
import { COMPLETION_LABELS, COMPLETION_TYPES, LESSON_TYPES, LEVEL_OPTIONS } from "@/server/admin/common";
import { saveCourseAction, saveCoursePrerequisitesAction, saveLessonAction, saveModuleAction, savePathAction } from "@/server/admin/curriculum-actions";

import { AdminForm, CheckboxField, SelectField, TextArea, TextField } from "./admin-form";

type Opt = { value: string; label: string };

function Hidden({ id, updatedAt }: { id?: string; updatedAt?: string }) {
  return (
    <>
      {id && <input type="hidden" name="id" value={id} />}
      {updatedAt && <input type="hidden" name="_updated_at" value={updatedAt} />}
    </>
  );
}

/** Slug input; for published items an explicit acknowledgement is needed to change it. */
function SlugField({ value, published, base }: { value?: string; published: boolean; base: string }) {
  return (
    <div className="grid gap-2">
      <TextField name="slug" label="Slug" defaultValue={value} maxLength={80} placeholder="Generated from the title"
        hint={`Used in the address: ${base}/<slug>. Lowercase letters, numbers and hyphens. Leave empty to generate it from the title.`} />
      {published && <CheckboxField name="confirm_slug" label="I understand that changing the slug of published content breaks existing links" />}
    </div>
  );
}

const save = (label = "Save changes") => (
  <div><SubmitButton pendingLabel="Saving…">{label}</SubmitButton></div>
);

export function PathForm({ path }: { path?: { id: string; title: string; slug: string; summary: string | null; description: string | null; level: string | null; estimated_hours: number | null; certificate_code: string | null; status: string; updated_at: string } }) {
  return (
    <AdminForm action={savePathAction}>
      <Hidden id={path?.id} updatedAt={path?.updated_at} />
      <TextField name="title" label="Title" required defaultValue={path?.title} maxLength={160} />
      <SlugField value={path?.slug} published={path?.status === "published"} base="/paths" />
      <TextArea name="summary" label="Summary" defaultValue={path?.summary} rows={2} maxLength={400} hint="One or two sentences shown on the path card." />
      <TextArea name="description" label="Description" defaultValue={path?.description} rows={5} maxLength={4000} />
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField name="level" label="Level" defaultValue={path?.level} options={LEVEL_OPTIONS} emptyLabel="Not set" />
        <TextField name="estimated_hours" label="Estimated hours" type="number" defaultValue={path?.estimated_hours} />
        <TextField name="certificate_code" label="Certificate code" defaultValue={path?.certificate_code} maxLength={6}
          hint="If set (e.g. DA), completing the path issues a certificate numbered TCC-DA-<year>-…" />
      </div>
      {save(path ? "Save changes" : "Create learning path")}
    </AdminForm>
  );
}

export function CourseForm({ course, paths, defaultPath }: { course?: { id: string; path_id: string; title: string; slug: string; summary: string | null; description: string | null; level: string | null; estimated_hours: number | null; theme: string | null; status: string; updated_at: string }; paths: Opt[]; defaultPath?: string }) {
  return (
    <AdminForm action={saveCourseAction}>
      <Hidden id={course?.id} updatedAt={course?.updated_at} />
      <SelectField name="path_id" label="Learning path" required defaultValue={course?.path_id ?? defaultPath} options={paths} emptyLabel="Choose…" />
      <TextField name="title" label="Title" required defaultValue={course?.title} maxLength={160} />
      <SlugField value={course?.slug} published={course?.status === "published"} base="/learn/<path>" />
      <TextArea name="summary" label="Summary" defaultValue={course?.summary} rows={2} maxLength={400} />
      <TextArea name="description" label="Description" defaultValue={course?.description} rows={5} maxLength={4000} />
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField name="level" label="Level" defaultValue={course?.level} options={LEVEL_OPTIONS} emptyLabel="Not set" />
        <TextField name="estimated_hours" label="Estimated hours" type="number" defaultValue={course?.estimated_hours} />
        <SelectField name="theme" label="Topic colour" defaultValue={course?.theme} emptyLabel="Default" options={[
          { value: "excel", label: "Excel" }, { value: "sql", label: "SQL" }, { value: "powerbi", label: "Power BI" }, { value: "dax", label: "DAX" }, { value: "model", label: "Modelling" },
        ]} />
      </div>
      <p className="text-xs text-muted">Every published course in a path is required for path completion and the certificate. Unpublished courses don&rsquo;t count.</p>
      {save(course ? "Save changes" : "Create course")}
    </AdminForm>
  );
}

export function PrerequisitesForm({ courseId, siblings, requires }: { courseId: string; siblings: { id: string; title: string; status: string }[]; requires: string[] }) {
  return (
    <AdminForm action={saveCoursePrerequisitesAction}>
      <input type="hidden" name="course_id" value={courseId} />
      {siblings.length ? (
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm text-muted">Learners must complete the ticked courses before starting this one.</legend>
          {siblings.map((s) => (
            <label key={s.id} className="flex items-center gap-2">
              <input type="checkbox" name="requires" value={s.id} defaultChecked={requires.includes(s.id)} disabled={s.status === "archived" && !requires.includes(s.id)} className="h-4 w-4" />
              <span>{s.title}</span>
              {s.status !== "published" && <span className="text-xs text-muted">({s.status}{s.status === "draft" ? ": learners can't complete an unpublished course" : ""})</span>}
            </label>
          ))}
        </fieldset>
      ) : (
        <p className="text-sm text-muted">There are no other courses in this path.</p>
      )}
      <p className="text-xs text-muted">Circular requirements (A needs B while B needs A) are refused, so a path can never become impossible to complete.</p>
      {siblings.length > 0 && save("Save prerequisites")}
    </AdminForm>
  );
}

export function ModuleForm({ mod, courses, defaultCourse }: { mod?: { id: string; course_id: string; title: string; slug: string; summary: string | null; estimated_minutes: number | null; status: string; updated_at: string }; courses: Opt[]; defaultCourse?: string }) {
  return (
    <AdminForm action={saveModuleAction}>
      <Hidden id={mod?.id} updatedAt={mod?.updated_at} />
      <SelectField name="course_id" label="Course" required defaultValue={mod?.course_id ?? defaultCourse} options={courses} emptyLabel="Choose…" />
      <TextField name="title" label="Title" required defaultValue={mod?.title} maxLength={160} />
      <SlugField value={mod?.slug} published={mod?.status === "published"} base="/learn/<path>/<course>" />
      <TextArea name="summary" label="Summary" defaultValue={mod?.summary} rows={3} maxLength={600} />
      <TextField name="estimated_minutes" label="Estimated minutes" type="number" defaultValue={mod?.estimated_minutes} />
      <p className="text-xs text-muted">A module is complete when all of its required published lessons are complete.</p>
      {save(mod ? "Save changes" : "Create module")}
    </AdminForm>
  );
}

const TYPE_LABELS: Record<string, string> = { reading: "Reading", video: "Video", exercise: "Exercise", quiz: "Quiz", project: "Project", practical: "Practical", resource: "Resource", mixed: "Mixed" };

export function LessonForm({ lesson, modules, defaultModule }: { lesson?: { id: string; module_id: string; title: string; slug: string; summary: string | null; lesson_type: string; completion_type: string; is_required: boolean; estimated_minutes: number | null; video_url: string | null; status: string; updated_at: string }; modules: Opt[]; defaultModule?: string }) {
  return (
    <AdminForm action={saveLessonAction}>
      <Hidden id={lesson?.id} updatedAt={lesson?.updated_at} />
      <SelectField name="module_id" label="Module" required defaultValue={lesson?.module_id ?? defaultModule} options={modules} emptyLabel="Choose…" />
      <TextField name="title" label="Title" required defaultValue={lesson?.title} maxLength={160} />
      <SlugField value={lesson?.slug} published={lesson?.status === "published"} base="…/<module>" />
      <TextArea name="summary" label="Summary" defaultValue={lesson?.summary} rows={2} maxLength={600} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField name="lesson_type" label="Lesson type" required defaultValue={lesson?.lesson_type ?? "reading"} options={LESSON_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] ?? t }))} />
        <SelectField name="completion_type" label="Completed by" required defaultValue={lesson?.completion_type ?? "manual"} options={COMPLETION_TYPES.map((t) => ({ value: t, label: COMPLETION_LABELS[t] }))}
          hint="Assessment, SQL challenge and project lessons need that activity attached and published before the lesson can be published." />
        <TextField name="estimated_minutes" label="Estimated minutes" type="number" defaultValue={lesson?.estimated_minutes} />
        <TextField name="video_url" label="Video address (video lessons)" type="url" defaultValue={lesson?.video_url} placeholder="https://…" />
      </div>
      <CheckboxField name="is_required" label="Required for module and course completion" defaultChecked={lesson?.is_required ?? true} />
      {save(lesson ? "Save details" : "Create lesson")}
    </AdminForm>
  );
}
