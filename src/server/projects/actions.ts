"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { isPlainText, matchesSignature } from "@/lib/projects/files";
import { routes } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/server/auth/session";
import { logEvent } from "@/server/observability/log";
import { checkRateLimit } from "@/server/security/rate-limit";
import { GradingNotConfiguredError, nowSeconds, sign } from "@/server/sql/signing";

/**
 * Project actions (learner side). The browser can only ask for these steps; ownership,
 * access, file rules, state transitions and submission numbers are decided by the database
 * functions they call. Files are uploaded straight from the browser to private Storage with
 * a per-file signed upload URL, which Storage only honours for a path the database has
 * registered as a pending file of the learner's own draft.
 */

const BUCKET = "project-submissions";
const slug = z.string().regex(/^[a-z0-9-]+$/).max(100);

/** Messages raised by the database functions that are written for learners. */
const KNOWN = [
  "not enrolled", "locked", "not found", "used all", "isn't available yet", "already been submitted", "already passed", "waiting for review",
  "isn't accepted", "too large", "is empty", "needs a name", "at most", "Upload the required", "still uploading", "insight summary",
  "didn't finish", "Unknown deliverable", "reflection once", "recommendations", "declaration",
];
function friendly(message: string | undefined, fallback: string): string {
  if (!message) return fallback;
  if (message.includes("Not authenticated")) return "Your session has expired. Please sign in again.";
  return KNOWN.some((k) => message.includes(k)) ? message : fallback;
}
const sessionExpired = { ok: false as const, message: "Your session has expired. Please sign in again." };
const refresh = (projectSlug?: string) => {
  revalidatePath(routes.projects);
  if (projectSlug) revalidatePath(`${routes.projects}/${projectSlug}`);
};

// Start / continue -------------------------------------------------------------------------------
export type FormState = { status: "idle" } | { status: "error"; message: string };

export async function startProjectAction(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!(await getViewer())) return { status: "error", message: sessionExpired.message };
  const parsed = z.object({ projectId: z.uuid(), projectSlug: slug }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("start_project_draft", { p_project_id: parsed.data.projectId });
  if (error) return { status: "error", message: friendly(error.message, "We couldn’t start your submission. Please try again.") };
  refresh(parsed.data.projectSlug);
  redirect(`${routes.projects}/${parsed.data.projectSlug}#workspace`);
}

// Draft text ----------------------------------------------------------------------------------------
export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; message: string };

const draftText = z.object({
  submissionId: z.uuid(),
  notes: z.string().max(5000).nullable(),
  insightSummary: z.string().max(5000).nullable(),
  recommendations: z.string().max(5000).nullable().optional(),
});

export async function saveDraftAction(input: z.input<typeof draftText>): Promise<ActionResult<{ savedAt: string }>> {
  if (!(await getViewer())) return sessionExpired;
  const parsed = draftText.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Each text field can be at most 5,000 characters." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_project_draft", {
    p_submission_id: parsed.data.submissionId,
    p_notes: parsed.data.notes,
    p_insight_summary: parsed.data.insightSummary,
    p_recommendations: parsed.data.recommendations ?? null,
  });
  if (error) return { ok: false, message: friendly(error.message, "Your draft couldn’t be saved. Check your connection and try again.") };
  return { ok: true, savedAt: new Date().toISOString() };
}

// Uploads -----------------------------------------------------------------------------------------
const uploadRequest = z.object({
  submissionId: z.uuid(),
  deliverableId: z.uuid(),
  filename: z.string().min(1).max(255),
  size: z.number().int().positive().max(1024 * 1024 * 1024),
});

/** Registers the file and returns a one-time signed upload URL for its server-generated path. */
export async function requestUploadAction(
  input: z.input<typeof uploadRequest>,
): Promise<ActionResult<{ fileId: string; signedUrl: string; mimeType: string }>> {
  const viewer = await getViewer();
  if (!viewer) return sessionExpired;
  if (!(await checkRateLimit("uploadRequestUser", viewer.id)).ok) return { ok: false, message: "Too many uploads started in a short time. Wait a few minutes and try again." };
  const parsed = uploadRequest.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That file can’t be uploaded." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("request_project_upload", {
    p_submission_id: parsed.data.submissionId,
    p_deliverable_id: parsed.data.deliverableId,
    p_filename: parsed.data.filename,
    p_size: parsed.data.size,
  });
  if (error || !data) return { ok: false, message: friendly(error?.message, "The upload couldn’t be started. Please try again.") };
  const reg = data as { file_id: string; storage_path: string; mime_type: string };
  const signed = await supabase.storage.from(BUCKET).createSignedUploadUrl(reg.storage_path);
  if (signed.error || !signed.data) {
    logEvent("error", "upload.signed_url_failed", { detail: signed.error?.message });
    await supabase.rpc("remove_project_file", { p_file_id: reg.file_id });
    return { ok: false, message: "The upload couldn’t be started. Please try again." };
  }
  return { ok: true, fileId: reg.file_id, signedUrl: signed.data.signedUrl, mimeType: reg.mime_type };
}

/** Reads the first bytes of the stored object through a short-lived signed URL. */
async function firstBytes(supabase: Awaited<ReturnType<typeof createClient>>, path: string, count = 16): Promise<Uint8Array | null> {
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60);
  if (!data?.signedUrl) return null;
  try {
    const res = await fetch(data.signedUrl, { headers: { Range: `bytes=0-${count - 1}` }, cache: "no-store" });
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer()).slice(0, count);
  } catch {
    return null;
  }
}

async function discard(supabase: Awaited<ReturnType<typeof createClient>>, fileId: string) {
  const { data: path } = await supabase.rpc("remove_project_file", { p_file_id: fileId });
  if (path) {
    const { error } = await supabase.storage.from(BUCKET).remove([path]);
    if (error) logEvent("error", "upload.discard_cleanup_failed", { detail: error.message });
  }
}

/**
 * Completes an upload: checks the stored file really is the type its extension claims (file
 * signature), then lets the database confirm it from the stored object's real size.
 */
export async function confirmUploadAction(input: { fileId: string; projectSlug: string }): Promise<ActionResult> {
  const viewer = await getViewer();
  if (!viewer) return sessionExpired;
  const parsed = z.object({ fileId: z.uuid(), projectSlug: slug }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "Invalid request." };
  const supabase = await createClient();
  const { data: file } = await supabase
    .from("project_submission_files")
    .select("id, storage_path, extension, upload_status, project_file_types(magic_hex, content_kind)")
    .eq("id", parsed.data.fileId)
    .maybeSingle();
  if (!file) return { ok: false, message: "File not found." };
  const type = file.project_file_types as unknown as { magic_hex: string | null; content_kind: "binary" | "text" } | null;
  const text = type?.content_kind === "text";
  const bytes = await firstBytes(supabase, file.storage_path, text ? 64 * 1024 : 16);
  if (!bytes) return { ok: false, message: "The upload didn’t finish. Please try again." };
  if (text ? !isPlainText(bytes) : !type?.magic_hex || !matchesSignature(bytes, type.magic_hex)) {
    await discard(supabase, file.id);
    refresh(parsed.data.projectSlug);
    return { ok: false, message: `This file isn’t a valid .${file.extension} file, so it was removed. Check you saved it in the right format and try again.` };
  }
  // The database only accepts a confirmation signed by this server (after the check above).
  let signature: string;
  const issuedAt = nowSeconds();
  try {
    signature = sign(`project-upload|${file.id}|${viewer.id}|${issuedAt}`);
  } catch (e) {
    if (e instanceof GradingNotConfiguredError) logEvent("error", "upload.signing_not_configured");
    return { ok: false, message: "Uploads aren’t available right now. Please try again later." };
  }
  const { error } = await supabase.rpc("confirm_project_upload", { p_file_id: file.id, p_issued_at: issuedAt, p_signature: signature });
  if (error) {
    if (error.message.includes("too large")) await discard(supabase, file.id);
    refresh(parsed.data.projectSlug);
    return { ok: false, message: friendly(error.message, "The upload couldn’t be confirmed. Please try again.") };
  }
  refresh(parsed.data.projectSlug);
  return { ok: true };
}

/** Removes a file (pending or uploaded) from the learner's draft. */
export async function removeFileAction(input: { fileId: string; projectSlug: string }): Promise<ActionResult> {
  if (!(await getViewer())) return sessionExpired;
  const parsed = z.object({ fileId: z.uuid(), projectSlug: slug }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "Invalid request." };
  const supabase = await createClient();
  const { data: path, error } = await supabase.rpc("remove_project_file", { p_file_id: parsed.data.fileId });
  if (error) return { ok: false, message: friendly(error.message, "The file couldn’t be removed. Please try again.") };
  // The database row is gone, so the file no longer counts. Deleting the object is cleanup:
  // if it fails, the object stays private in the learner's draft folder and can't be submitted.
  if (path) {
    const { error: storageError } = await supabase.storage.from(BUCKET).remove([path]);
    if (storageError) logEvent("error", "upload.storage_cleanup_failed", { detail: storageError.message });
  }
  refresh(parsed.data.projectSlug);
  return { ok: true };
}

// Submit ------------------------------------------------------------------------------------------
export async function submitProjectAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const viewer = await getViewer();
  if (!viewer) return { status: "error", message: sessionExpired.message };
  if (!(await checkRateLimit("projectSubmitUser", viewer.id)).ok) return { status: "error", message: "Too many submissions in a short time. Wait a few minutes and try again." };
  const parsed = z
    .object({
      submissionId: z.uuid(), projectSlug: slug, notes: z.string().max(5000).optional(), insightSummary: z.string().max(5000).optional(),
      recommendations: z.string().max(5000).optional(), confirm: z.literal("yes"),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { status: "error", message: parsed.error.issues.some((i) => i.path[0] === "confirm") ? "Confirm the declaration before submitting." : "Invalid request." };
  }
  const supabase = await createClient();
  // Save the latest text first so what's submitted is exactly what's on screen.
  const saved = await supabase.rpc("save_project_draft", {
    p_submission_id: parsed.data.submissionId,
    p_notes: parsed.data.notes ?? null,
    p_insight_summary: parsed.data.insightSummary ?? null,
    p_recommendations: parsed.data.recommendations ?? null,
  });
  if (saved.error && !saved.error.message.includes("already been submitted")) {
    return { status: "error", message: friendly(saved.error.message, "Your submission couldn’t be saved. Please try again.") };
  }
  // The confirmation checkbox is the declaration when the project defines one.
  const { data, error } = await supabase.rpc("submit_project", { p_submission_id: parsed.data.submissionId, p_declaration: true });
  if (error || !data) return { status: "error", message: friendly(error?.message, "Your project couldn’t be submitted. Please try again.") };
  const result = data as { submission_number: number };
  refresh(parsed.data.projectSlug);
  revalidatePath(routes.dashboard);
  redirect(`${routes.projects}/${parsed.data.projectSlug}?submitted=${result.submission_number}#status`);
}

// Reflection ----------------------------------------------------------------------------------------
export async function saveReflectionAction(_prev: FormState | { status: "saved" }, formData: FormData): Promise<FormState | { status: "saved" }> {
  if (!(await getViewer())) return { status: "error", message: sessionExpired.message };
  const parsed = z.object({ submissionId: z.uuid(), projectSlug: slug, reflection: z.string().max(5000) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", message: "Your reflection can be at most 5,000 characters." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_project_reflection", { p_submission_id: parsed.data.submissionId, p_reflection: parsed.data.reflection });
  if (error) return { status: "error", message: friendly(error.message, "Your reflection couldn’t be saved. Please try again.") };
  refresh(parsed.data.projectSlug);
  return { status: "saved" };
}
