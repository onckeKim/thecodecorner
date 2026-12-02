"use client";

import { SubmitButton } from "@/components/ui/submit-button";
import { addLinkResourceAction } from "@/server/admin/resource-actions";

import { AdminForm, TextField } from "./admin-form";

export function LinkResourceForm({ lessonId }: { lessonId: string }) {
  return (
    <AdminForm action={addLinkResourceAction} className="grid gap-3">
      <input type="hidden" name="lesson_id" value={lessonId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField name="title" label="Link title" maxLength={160} />
        <TextField name="external_url" label="Address (https)" type="url" placeholder="https://…" />
      </div>
      <TextField name="description" label="Description (optional)" maxLength={500} />
      <div><SubmitButton variant="ghost" pendingLabel="Adding…">Add link</SubmitButton></div>
    </AdminForm>
  );
}
