"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Callout } from "@/components/ui/callout";
import { RESOURCE_ACCEPT } from "@/server/admin/resource-types";
import { registerResourceAction, requestResourceUploadAction } from "@/server/admin/resource-actions";

/**
 * Uploads a learning resource to the private bucket and attaches it to a lesson:
 * the server validates and signs the upload, the browser uploads directly to storage,
 * then the server checks the stored file's size and signature before attaching it.
 */
export function ResourceUpload({ lessonId, lessons }: { lessonId?: string; lessons?: { value: string; label: string }[] }) {
  const id = useId();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const file = data.get("file");
    const target = (lessonId ?? String(data.get("lesson") ?? "")).trim();
    const title = String(data.get("title") ?? "").trim();
    if (!(file instanceof File) || !file.size) return setMsg({ ok: false, text: "Choose a file to upload." });
    if (!target) return setMsg({ ok: false, text: "Choose the lesson the file belongs to." });
    if (!title) return setMsg({ ok: false, text: "Give the resource a title." });
    setBusy(true);
    setMsg(null);
    try {
      const req = await requestResourceUploadAction({ lessonId: target, filename: file.name, size: file.size });
      if (req.status !== "success") return setMsg({ ok: false, text: req.message ?? "Upload refused." });
      const { path, url, mime } = req.data as { path: string; url: string; mime: string };
      const up = await fetch(url, { method: "PUT", body: file, headers: { "content-type": mime, "x-upsert": "false" } }).catch(() => null);
      if (!up?.ok) return setMsg({ ok: false, text: "The upload failed. Check the file and try again." });
      const reg = await registerResourceAction({ lessonId: target, path, title, description: String(data.get("description") ?? "") });
      setMsg({ ok: reg.status === "success", text: reg.message ?? "" });
      if (reg.status === "success") {
        form.reset();
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-3" aria-busy={busy}>
      {lessons && (
        <div className="field">
          <label htmlFor={`${id}-l`}>Lesson</label>
          <select id={`${id}-l`} name="lesson" className="input" defaultValue=""><option value="">Choose…</option>{lessons.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select>
        </div>
      )}
      <div className="field">
        <label htmlFor={`${id}-f`}>File</label>
        <input id={`${id}-f`} type="file" name="file" accept={RESOURCE_ACCEPT} className="input" aria-describedby={`${id}-h`} />
        <span id={`${id}-h`} className="hint">PDF, CSV, TXT, XLSX, DOCX, PPTX, ZIP, SQLite or images, up to 50 MB. Files are stored privately and only offered to learners who can open the lesson. They are not malware-scanned, so upload only files from trusted sources.</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="field"><label htmlFor={`${id}-t`}>Title</label><input id={`${id}-t`} name="title" className="input" maxLength={160} /></div>
        <div className="field"><label htmlFor={`${id}-d`}>Description (optional)</label><input id={`${id}-d`} name="description" className="input" maxLength={500} /></div>
      </div>
      <div><button type="submit" className="btn btn--primary" disabled={busy} aria-busy={busy}>{busy ? "Uploading…" : "Upload and attach"}</button></div>
      {msg && <Callout variant={msg.ok ? "success" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</Callout>}
    </form>
  );
}
