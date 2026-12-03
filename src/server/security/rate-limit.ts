import "server-only";

import { createHash, createHmac } from "node:crypto";

import { headers } from "next/headers";

import { rateLimit as memoryLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { logEvent } from "@/server/observability/log";

/**
 * Shared rate limits for abuse-prone actions.
 *
 * Counters live in the database (private.rate_limits), so they hold across every server
 * instance. Keys are SHA-256 hashes of "<rule>|<identifier>", so no email address or IP
 * address is stored. Each call is signed with the server-only secret (SQL_GRADER_SECRET,
 * with its own "ratelimit|" purpose prefix), so a browser can't spend or reset anybody's
 * quota by calling the database directly.
 *
 * If the shared store is unavailable (secret missing, database error) the check falls back to
 * an in-memory limit per instance and logs the failure: availability of sign-in matters more
 * than a perfect count, and Supabase Auth keeps its own limits behind this one.
 */
export const LIMITS = {
  // Per IP: generous, because schools and offices share one address (NAT).
  loginIp: { limit: 100, windowSeconds: 600 },
  // Per account: counts FAILED sign-ins only (see signIn), so legitimate use never locks anyone out.
  loginFailuresEmail: { limit: 10, windowSeconds: 900 },
  registerIp: { limit: 30, windowSeconds: 3600 },
  resendEmail: { limit: 3, windowSeconds: 3600 },
  resetIp: { limit: 10, windowSeconds: 3600 },
  resetEmail: { limit: 3, windowSeconds: 3600 },
  passwordUpdateUser: { limit: 10, windowSeconds: 3600 },
  verifyIp: { limit: 60, windowSeconds: 60 },
  sqlGradeUser: { limit: 20, windowSeconds: 60 },
  uploadRequestUser: { limit: 40, windowSeconds: 600 },
  quizStartUser: { limit: 20, windowSeconds: 600 },
  projectSubmitUser: { limit: 10, windowSeconds: 600 },
} as const satisfies Record<string, { limit: number; windowSeconds: number }>;

export type LimitRule = keyof typeof LIMITS;
export type LimitResult = { ok: boolean; retryAfterSeconds: number };

export function rateLimitKey(rule: LimitRule, identifier: string): string {
  return createHash("sha256").update(`${rule}|${identifier.trim().toLowerCase()}`, "utf8").digest("hex");
}

export function signRateLimit(key: string, limit: number, windowSeconds: number, issuedAt: number, secret: string, purpose: "ratelimit" | "ratelimit-peek" = "ratelimit"): string {
  return createHmac("sha256", secret).update(`${purpose}|${key}|${limit}|${windowSeconds}|${issuedAt}`, "utf8").digest("hex");
}

/** The visitor's IP as reported by the hosting platform's edge (never trusted for anything but limits). */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return (
    h.get("x-nf-client-connection-ip") || // Netlify
    h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || // Vercel
    h.get("x-real-ip") ||
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

/** Records one attempt and reports whether the rule still allows it. */
export async function checkRateLimit(rule: LimitRule, identifier: string): Promise<LimitResult> {
  return callLimiter(rule, identifier, "ratelimit");
}

/** Reports whether the rule would allow another attempt, without recording one. */
export async function peekRateLimit(rule: LimitRule, identifier: string): Promise<LimitResult> {
  return callLimiter(rule, identifier, "ratelimit-peek");
}

async function callLimiter(rule: LimitRule, identifier: string, purpose: "ratelimit" | "ratelimit-peek"): Promise<LimitResult> {
  const { limit, windowSeconds } = LIMITS[rule];
  const key = rateLimitKey(rule, identifier);
  const secret = process.env.SQL_GRADER_SECRET;
  if (secret && secret.length >= 32) {
    try {
      const issuedAt = Math.floor(Date.now() / 1000);
      const supabase = await createClient();
      const { data, error } = await supabase.rpc(purpose === "ratelimit" ? "rate_limit_hit" : "rate_limit_peek", {
        p_key: key, p_limit: limit, p_window_seconds: windowSeconds, p_issued_at: issuedAt,
        p_signature: signRateLimit(key, limit, windowSeconds, issuedAt, secret, purpose),
      });
      if (!error && data) {
        const r = data as { allowed: boolean; retry_after: number };
        if (!r.allowed) logEvent("warn", "rate_limit.exceeded", { rule });
        return { ok: r.allowed, retryAfterSeconds: r.retry_after };
      }
      logEvent("error", "rate_limit.store_failed", { rule, code: error?.code });
    } catch (e) {
      logEvent("error", "rate_limit.store_failed", { rule, message: e instanceof Error ? e.message.slice(0, 120) : "unknown" });
    }
  } else {
    logEvent("error", "rate_limit.not_configured", { rule });
  }
  if (purpose === "ratelimit-peek") return { ok: true, retryAfterSeconds: 0 };
  const m = memoryLimit(key, limit, windowSeconds * 1000);
  return { ok: m.ok, retryAfterSeconds: m.retryAfterSeconds };
}

/** Checks several rules; the first one that is exhausted wins. */
export async function checkRateLimits(checks: Array<[LimitRule, string]>): Promise<LimitResult> {
  for (const [rule, id] of checks) {
    const r = await checkRateLimit(rule, id);
    if (!r.ok) return r;
  }
  return { ok: true, retryAfterSeconds: 0 };
}
