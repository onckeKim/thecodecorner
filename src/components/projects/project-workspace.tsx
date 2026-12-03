"use client";

import { useRouter } from "next/navigation";
import { useActionState, useCallback, useEffect, useState } from "react";

import { SubmitButton } from "@/components/ui/submit-button";
import { acceptAttribute, checkFileChoice, formatBytes } from "@/lib/projects/files";
import {
  confirmUploadAction,
  removeFileAction,
  requestUploadAction,
  saveDraftAction,
  submitProjectAction,
  type FormState,
} from "@/server/projects/actions";
import type { Deliverable, SubmissionFile } from "@/server/projects/service";

type Props = {
  projectSlug: string;
  submissionId: string;
  isResubmission: boolean;
  deliverables: Deliverable[];
  files: SubmissionFile[];
  notes: string;
  insightSummary: string;
  insight: { prompt: string | null; required: boolean; minChars: number };
  /** Recommendations field (null = the project doesn't ask for them). */
  recommendations: { value: string; prompt: string | null; required: boolean; minChars: number } | null;
  /** The project's declaration; null = the generic confirmation. */
  declarationText: string | null;
};

type Upload = { name: string; percent: number; xhr: XMLHttpRequest | null; fileId: string | null; note?: string };

/** Uploads one file to its signed URL, reporting progress. Resolves on HTTP 2xx. */
function putFile(url: string, file: File, mimeType: string, onProgress: (pct: number) => void, register: (x: XMLHttpRequest) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    register(xhr);
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", mimeType);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader("cache-control", "max-age=3600");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new UploadHttpError(xhr.status)));
    xhr.onerror = () => reject(new Error("network"));
    xhr.onabort = () => reject(new Error("aborted"));
    xhr.send(file);
  });
}

class UploadHttpError extends Error {
  constructor(readonly status: number) {
    super(`upload failed (${status})`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Waits (up to a minute) for the browser to report it is back online. */
async function waitForOnline() {
  for (let i = 0; i < 60 && typeof navigator !== "undefined" && !navigator.onLine; i++) await sleep(1000);
}

/**
 * putFile with retries for interrupted connections: network errors, timeouts, rate limits and
 * server errors are retried up to 3 times (the signed URL stays valid for 2 hours). A 409 on a
 * retry means an earlier attempt did reach storage; the server's confirm step then checks the
 * stored file's size and signature, so nothing unverified is accepted.
 */
async function putFileWithRetry(
  url: string, file: File, mimeType: string, onProgress: (pct: number) => void, register: (x: XMLHttpRequest) => void, onRetry: (attempt: number) => void,
): Promise<void> {
  const delays = [2000, 5000, 10000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await putFile(url, file, mimeType, onProgress, register);
    } catch (err) {
      if (err instanceof Error && err.message === "aborted") throw err;
      if (attempt > 0 && err instanceof UploadHttpError && err.status === 409) return;
      const retryable = !(err instanceof UploadHttpError) || err.status === 408 || err.status === 429 || err.status >= 500;
      if (!retryable || attempt >= delays.length) throw err;
      onRetry(attempt + 1);
      await waitForOnline();
      await sleep(delays[attempt] ?? 10000);
    }
  }
}

export function ProjectWorkspace(props: Props) {
  const { projectSlug, submissionId, deliverables, files, insight } = props;
  const router = useRouter();
  const [uploads, setUploads] = useState<Record<string, Upload | undefined>>({});
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busyFile, setBusyFile] = useState<string | null>(null);
  const [notes, setNotes] = useState(props.notes);
  const [summary, setSummary] = useState(props.insightSummary);
  const [recs, setRecs] = useState(props.recommendations?.value ?? "");
  const [saveState, setSaveState] = useState<{ kind: "idle" | "saving" | "saved" | "error"; message?: string }>({ kind: "idle" });
  const [submitState, submitAction] = useActionState<FormState, FormData>(submitProjectAction, { status: "idle" });
  const [lastSaved, setLastSaved] = useState({ notes: props.notes, summary: props.insightSummary, recs: props.recommendations?.value ?? "" });
  const uploading = Object.values(uploads).some(Boolean);

  // Warn before leaving while a file is uploading or text is unsaved.
  const dirty = notes !== lastSaved.notes || summary !== lastSaved.summary || recs !== lastSaved.recs;
  useEffect(() => {
    if (!uploading && !dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uploading, dirty]);

  const save = useCallback(async () => {
    if (notes === lastSaved.notes && summary === lastSaved.summary && recs === lastSaved.recs) return;
    setSaveState({ kind: "saving" });
    const res = await saveDraftAction({ submissionId, notes: notes || null, insightSummary: summary || null, recommendations: recs || null });
    if (res.ok) {
      setLastSaved({ notes, summary, recs });
      setSaveState({ kind: "saved" });
    } else setSaveState({ kind: "error", message: res.message });
  }, [notes, summary, recs, submissionId, lastSaved]);

  // Autosave text a moment after typing stops.
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(save, 1500);
    return () => clearTimeout(t);
  }, [dirty, save]);

  async function upload(d: Deliverable, file: File) {
    const existing = files.filter((f) => f.deliverableId === d.id).length;
    const problem = checkFileChoice(file, { allowedExtensions: d.extensions, maxSizeBytes: d.maxSizeBytes, maxFiles: d.maxFiles }, existing);
    setErrors((e) => ({ ...e, [d.id]: problem ?? undefined }));
    if (problem) return;

    setUploads((u) => ({ ...u, [d.id]: { name: file.name, percent: 0, xhr: null, fileId: null } }));
    const req = await requestUploadAction({ submissionId, deliverableId: d.id, filename: file.name, size: file.size });
    if (!req.ok) {
      setUploads((u) => ({ ...u, [d.id]: undefined }));
      setErrors((e) => ({ ...e, [d.id]: req.message }));
      return;
    }
    try {
      await putFileWithRetry(
        req.signedUrl,
        file,
        req.mimeType,
        (percent) => setUploads((u) => (u[d.id] ? { ...u, [d.id]: { ...u[d.id]!, percent, note: undefined } } : u)),
        (xhr) => setUploads((u) => (u[d.id] ? { ...u, [d.id]: { ...u[d.id]!, xhr, fileId: req.fileId } } : u)),
        (n) => setUploads((u) => (u[d.id] ? { ...u, [d.id]: { ...u[d.id]!, percent: 0, note: `Connection interrupted. Retrying (attempt ${n + 1} of 4)…` } } : u)),
      );
      const done = await confirmUploadAction({ fileId: req.fileId, projectSlug });
      if (!done.ok) setErrors((e) => ({ ...e, [d.id]: done.message }));
    } catch (err) {
      const aborted = err instanceof Error && err.message === "aborted";
      // The registered file never completed: remove it so it doesn't block submission.
      await removeFileAction({ fileId: req.fileId, projectSlug });
      if (!aborted) setErrors((e) => ({ ...e, [d.id]: "The upload failed after several tries. Check your connection and try again. Large files upload more reliably on a stable Wi-Fi connection." }));
    } finally {
      setUploads((u) => ({ ...u, [d.id]: undefined }));
      router.refresh();
    }
  }

  async function remove(fileId: string, deliverableId: string) {
    setBusyFile(fileId);
    const res = await removeFileAction({ fileId, projectSlug });
    setBusyFile(null);
    setErrors((e) => ({ ...e, [deliverableId]: res.ok ? undefined : res.message }));
    router.refresh();
  }

  // Submission checklist (the database checks all of this again).
  const missing = deliverables.filter((d) => d.required && !files.some((f) => f.deliverableId === d.id && f.uploaded)).map((d) => d.title);
  const pending = files.filter((f) => !f.uploaded);
  const minChars = insight.required ? Math.max(insight.minChars, 1) : 0;
  const insightShort = summary.trim().length < minChars;
  const recCfg = props.recommendations;
  const recMin = recCfg?.required ? Math.max(recCfg.minChars, 1) : 0;
  const recsShort = recs.trim().length < recMin;
  const ready = !missing.length && !pending.length && !insightShort && !recsShort && !uploading;

  return (
    <div className="grid gap-8">
      {props.isResubmission && (
        <p className="callout callout--hint m-0">
          <strong>Resubmission.</strong> Your notes and insight summary were copied from your last submission. Upload your updated files below. Earlier versions stay in your history.
        </p>
      )}

      <section aria-labelledby="files-heading" className="grid gap-4">
        <h3 id="files-heading" className="m-0 text-lg">1. Upload your files</h3>
        {deliverables.map((d) => {
          const mine = files.filter((f) => f.deliverableId === d.id);
          const up = uploads[d.id];
          const err = errors[d.id];
          const inputId = `file-${d.id}`;
          const full = mine.length >= d.maxFiles;
          return (
            <div key={d.id} className="card grid gap-3 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium text-ink">{d.title}</span>
                <span className="font-code text-xs text-subtle">
                  {d.required ? "Required" : "Optional"} · {d.extensions.map((e) => `.${e}`).join(", ")} · max {formatBytes(d.maxSizeBytes)}
                  {d.maxFiles > 1 && ` · up to ${d.maxFiles} files`}
                </span>
              </div>
              {d.description && <p className="m-0 text-sm text-muted">{d.description}</p>}
              {mine.length > 0 && (
                <ul className="m-0 grid list-none gap-2 p-0">
                  {mine.map((f) => (
                    <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-line px-3 py-2 text-sm">
                      <span className="min-w-0 break-all">
                        {f.uploaded ? "✓ " : "⚠ "}
                        <b>{f.name}</b> <span className="text-subtle">· {formatBytes(f.sizeBytes ?? f.declaredSize)}</span>
                        {!f.uploaded && <span className="block text-xs" style={{ color: "var(--error)" }}>This upload didn’t finish. Remove it and upload the file again.</span>}
                      </span>
                      <button type="button" className="btn btn--ghost btn--sm" disabled={busyFile === f.id || uploading} onClick={() => remove(f.id, d.id)}>
                        {busyFile === f.id ? "Removing…" : "Remove"}<span className="sr-only"> {f.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {up ? (
                <div className="grid gap-2" aria-live="polite">
                  <div className="progress-label"><span className="break-all">Uploading {up.name}</span><span>{up.percent}%</span></div>
                  <div className="progress" role="progressbar" aria-label={`Uploading ${up.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={up.percent}>
                    <span style={{ width: `${up.percent}%` }} />
                  </div>
                  {up.note && <p className="m-0 text-sm text-muted" role="status">{up.note}</p>}
                  <div><button type="button" className="btn btn--ghost btn--sm" onClick={() => up.xhr?.abort()} disabled={!up.xhr}>Cancel upload</button></div>
                </div>
              ) : (
                !full && (
                  <div>
                    <label htmlFor={inputId} className="btn btn--ghost btn--sm cursor-pointer">
                      {mine.length ? "Add another file" : "Choose file"}
                      <span className="sr-only"> for {d.title}</span>
                    </label>
                    <input
                      id={inputId}
                      type="file"
                      className="sr-only"
                      accept={acceptAttribute(d.extensions)}
                      disabled={uploading}
                      onChange={(e) => {
                        const file = e.currentTarget.files?.[0];
                        e.currentTarget.value = "";
                        if (file) void upload(d, file);
                      }}
                    />
                  </div>
                )
              )}
              {err && <p className="callout callout--error m-0 text-sm" role="alert">{err}</p>}
            </div>
          );
        })}
        <p className="m-0 text-xs text-subtle">
          Files are stored privately and only you and the review team can open them. Uploaded files aren’t virus-scanned yet, so only upload your own project files.
        </p>
      </section>

      <section aria-labelledby="written-heading" className="grid gap-4">
        <h3 id="written-heading" className="m-0 text-lg">2. Add your written answers</h3>
        <div className="field">
          <label htmlFor="insight-summary">Insight summary {insight.required ? "(required)" : "(optional)"}</label>
          {insight.prompt && <span className="hint" id="insight-hint">{insight.prompt}</span>}
          <textarea
            id="insight-summary"
            className="input"
            rows={8}
            maxLength={5000}
            value={summary}
            aria-describedby={insight.prompt ? "insight-hint insight-count" : "insight-count"}
            aria-invalid={insight.required && insightShort && summary.length > 0 ? true : undefined}
            onChange={(e) => setSummary(e.target.value)}
            onBlur={save}
          />
          <span className="hint" id="insight-count">
            {summary.trim().length} characters{minChars > 1 ? ` · at least ${minChars} needed` : ""} · max 5,000
          </span>
        </div>
        {recCfg && (
          <div className="field">
            <label htmlFor="recommendations">Recommendations {recCfg.required ? "(required)" : "(optional)"}</label>
            {recCfg.prompt && <span className="hint" id="recs-hint">{recCfg.prompt}</span>}
            <textarea
              id="recommendations"
              className="input"
              rows={6}
              maxLength={5000}
              value={recs}
              aria-describedby={recCfg.prompt ? "recs-hint recs-count" : "recs-count"}
              aria-invalid={recCfg.required && recsShort && recs.length > 0 ? true : undefined}
              onChange={(e) => setRecs(e.target.value)}
              onBlur={save}
            />
            <span className="hint" id="recs-count">
              {recs.trim().length} characters{recMin > 1 ? ` · at least ${recMin} needed` : ""} · max 5,000
            </span>
          </div>
        )}
        <div className="field">
          <label htmlFor="notes">Notes for the reviewer (optional)</label>
          <span className="hint" id="notes-hint">Anything the reviewer should know: where to find things in your file, assumptions you made.</span>
          <textarea id="notes" className="input" rows={4} maxLength={5000} value={notes} aria-describedby="notes-hint" onChange={(e) => setNotes(e.target.value)} onBlur={save} />
        </div>
        <p className="m-0 text-xs text-subtle" aria-live="polite">
          {saveState.kind === "saving" ? "Saving…" : saveState.kind === "saved" ? "Draft saved." : saveState.kind === "error" ? <span style={{ color: "var(--error)" }}>{saveState.message}</span> : dirty ? "Unsaved changes" : "Your draft is saved automatically."}
        </p>
      </section>

      <section aria-labelledby="submit-heading" className="grid gap-4">
        <h3 id="submit-heading" className="m-0 text-lg">3. Submit for review</h3>
        <ul className="check-list m-0">
          {[
            { done: !missing.length, text: missing.length ? `Upload: ${missing.join(", ")}` : "Required files uploaded" },
            ...(pending.length ? [{ done: false, text: "Remove or re-upload unfinished files" }] : []),
            ...(insight.required ? [{ done: !insightShort, text: insightShort ? `Write your insight summary (at least ${minChars} characters)` : "Insight summary written" }] : []),
            ...(recCfg?.required ? [{ done: !recsShort, text: recsShort ? `Write your recommendations (at least ${recMin} characters)` : "Recommendations written" }] : []),
          ].map((c) => (
            <li key={c.text}>
              <span aria-hidden="true" style={{ color: c.done ? "var(--success)" : "var(--text-subtle)" }}>{c.done ? "✓" : "○"}</span>{" "}
              <span className="sr-only">{c.done ? "Done: " : "To do: "}</span>
              {c.text}
            </li>
          ))}
        </ul>
        <form action={submitAction} className="grid gap-3" onSubmit={() => setLastSaved({ notes, summary, recs })}>
          <input type="hidden" name="submissionId" value={submissionId} />
          <input type="hidden" name="projectSlug" value={projectSlug} />
          <input type="hidden" name="notes" value={notes} />
          <input type="hidden" name="insightSummary" value={summary} />
          {recCfg && <input type="hidden" name="recommendations" value={recs} />}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="confirm" value="yes" required className="mt-1" />
            <span>
              {props.declarationText ?? "This is my own work."} I understand I can’t change this version after submitting.
            </span>
          </label>
          <div>
            <SubmitButton pendingLabel="Submitting…" disabled={!ready}>Submit project</SubmitButton>
          </div>
          {submitState.status === "error" && <p className="callout callout--error m-0" role="alert">{submitState.message}</p>}
        </form>
      </section>
    </div>
  );
}
