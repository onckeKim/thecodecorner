import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { routes } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/server/auth/session";
import { logEvent } from "@/server/observability/log";

const SIGNED_URL_SECONDS = 60;
const BUCKET = "project-submissions";

/**
 * GET /downloads/submissions/:fileId: download of a project submission file.
 *
 * The file record is read as the signed-in user, so RLS only finds it for the learner who
 * submitted it or an admin reviewer. The storage path comes from the database (never from the
 * URL), the signed URL is short-lived and is checked again by the storage policy, and files
 * are always served as downloads (they are learner uploads and aren't virus-scanned).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  const go = (path: string) => {
    const res = NextResponse.redirect(new URL(path, request.url), 303);
    res.headers.set("Cache-Control", "no-store");
    return res;
  };
  const unavailable = (reason: "missing" | "error") => go(`${routes.download("unavailable")}?reason=${reason}`);

  const viewer = await getViewer();
  if (!viewer) return go(`${routes.login}?next=${encodeURIComponent(`/downloads/submissions/${fileId}`)}`);
  if (!z.uuid().safeParse(fileId).success) return unavailable("missing");

  const supabase = await createClient();
  const { data: file, error } = await supabase
    .from("project_submission_files")
    .select("id, storage_path, original_filename, upload_status")
    .eq("id", fileId)
    .maybeSingle();
  if (error) {
    logEvent("error", "downloads.submission_file_lookup_failed", { code: error.code });
    return unavailable("error");
  }
  if (!file || file.upload_status !== "uploaded") return unavailable("missing");

  const { data: signed, error: signError } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(file.storage_path, SIGNED_URL_SECONDS, { download: file.original_filename });
  if (signError || !signed?.signedUrl) {
    logEvent("error", "downloads.could_not_sign_submission_file", { fileId, message: signError?.message });
    return unavailable("missing");
  }
  return go(signed.signedUrl);
}
