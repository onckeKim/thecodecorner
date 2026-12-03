import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { routes } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/server/auth/session";
import { logEvent } from "@/server/observability/log";

/** Signed URLs are short-lived: long enough to start the download, useless if shared later. */
const SIGNED_URL_SECONDS = 60;
const BUCKET = "learning-resources";

/**
 * GET /downloads/:resourceId: access-checked download of a lesson resource file.
 *
 * 1. requires a signed-in, onboarded user;
 * 2. reads the resource as that user (RLS hides resources of unpublished lessons);
 * 3. checks the learner can access the lesson (enrolled + unlocked; admins bypass);
 * 4. asks Storage for a signed URL as that user, which the storage policy checks again.
 * The storage path never reaches the browser, only the short-lived signed URL.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ resourceId: string }> }) {
  const { resourceId } = await params;
  const go = (path: string) => {
    const res = NextResponse.redirect(new URL(path, request.url), 303);
    res.headers.set("Cache-Control", "no-store");
    return res;
  };
  const unavailable = (reason: "missing" | "locked" | "error") => go(`${routes.download("unavailable")}?reason=${reason}`);

  const viewer = await getViewer();
  if (!viewer) return go(`${routes.login}?next=${encodeURIComponent(routes.download(resourceId))}`);
  if (!viewer.onboardingCompleted && !viewer.isAdmin) return go(routes.onboarding);
  if (!z.uuid().safeParse(resourceId).success) return unavailable("missing");

  const supabase = await createClient();
  const { data: resource, error } = await supabase
    .from("lesson_resources")
    .select("id, lesson_id, title, resource_type, storage_path, external_url")
    .eq("id", resourceId)
    .maybeSingle();
  if (error) {
    logEvent("error", "downloads.resource_lookup_failed", { code: error.code });
    return unavailable("error");
  }
  if (!resource) return unavailable("missing");

  const { data: allowed, error: accessError } = await supabase.rpc("can_access_lesson", {
    p_user_id: viewer.id,
    p_lesson_id: resource.lesson_id,
  });
  if (accessError) {
    logEvent("error", "downloads.access_check_failed", { code: accessError.code });
    return unavailable("error");
  }
  if (!allowed) return unavailable("locked");

  if (resource.resource_type === "link") {
    const url = resource.external_url ? safeHttps(resource.external_url) : null;
    return url ? go(url) : unavailable("missing");
  }
  if (!resource.storage_path) return unavailable("missing");

  const filename = resource.storage_path.split("/").pop() ?? "resource";
  const { data: signed, error: signError } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(resource.storage_path, SIGNED_URL_SECONDS, { download: filename });
  if (signError || !signed?.signedUrl) {
    logEvent("error", "downloads.could_not_sign_resource", { resourceId, message: signError?.message });
    return unavailable("missing");
  }
  return go(signed.signedUrl);
}

function safeHttps(value: string): string | null {
  try {
    const u = new URL(value);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}
