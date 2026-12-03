import { NextResponse } from "next/server";

import { getPublicEnv } from "@/lib/env";
import { logEvent } from "@/server/observability/log";

/**
 * GET /api/health: availability check for uptime monitoring.
 * Returns 200 when the app is serving and the database answers a trivial public read, 503
 * otherwise. The response holds no configuration, schema, error text or credentials: just the
 * overall status, the database check result, the response time and the short build id.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  const env = getPublicEnv();
  let database: "ok" | "unavailable" | "not_configured" = "not_configured";
  if (env) {
    try {
      // Public, RLS-readable configuration row via the REST API with the publishable key.
      const res = await fetch(`${env.supabaseUrl}/rest/v1/platform_settings?select=key&limit=1`, {
        headers: { apikey: env.supabaseAnonKey, Authorization: `Bearer ${env.supabaseAnonKey}` },
        signal: AbortSignal.timeout(3000),
        cache: "no-store",
      });
      database = res.ok ? "ok" : "unavailable";
    } catch {
      database = "unavailable";
    }
  }
  const healthy = database === "ok";
  if (!healthy) logEvent("error", "health.check_failed", { database });
  const build = (process.env.COMMIT_REF ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7) || undefined;
  return NextResponse.json(
    { status: healthy ? "ok" : "degraded", database, responseMs: Date.now() - started, build },
    { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
