import { NextResponse, type NextRequest } from "next/server";

import { getPublicEnv } from "@/lib/env";
import { isProtectedPath, routes } from "@/lib/routes";
import { buildCsp, makeNonce } from "@/lib/security/csp";
import { updateSession } from "@/lib/supabase/proxy";

/**
 * Runs before every page request:
 *  1. refreshes the Supabase session cookie;
 *  2. sends signed-out visitors on protected routes to /login?next=…
 *
 * This is a convenience redirect only. Authorisation is enforced again server-side in
 * each protected layout/page/action (requireUser / requireAdmin) and by database RLS.
 */
export async function proxy(request: NextRequest) {
  // Per-request CSP nonce. Next.js reads the policy from the request headers and adds the
  // nonce to its own inline scripts; the root layout reads x-nonce for the theme script.
  const nonce = makeNonce();
  const https = request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
  const csp = buildCsp({ nonce, supabaseUrl: getPublicEnv()?.supabaseUrl, dev: process.env.NODE_ENV === "development", https });
  request.headers.set("x-nonce", nonce);
  request.headers.set("content-security-policy", csp);

  const result = await proxyInner(request);
  result.headers.set("Content-Security-Policy", csp);
  return result;
}

/** Request header carrying the user id the proxy validated (never accepted from the browser). */
const AUTH_USER_HEADER = "x-tcc-auth-user";

async function proxyInner(request: NextRequest): Promise<NextResponse> {
  // Anything a client sent under this name is discarded before the session is checked.
  request.headers.delete(AUTH_USER_HEADER);
  const { response: sessionResponse, userId, staffRoles } = await updateSession(request);
  // Pass the validated user id to server rendering so pages don't repeat the Auth round trip.
  // (RLS still authorises every query from the session token; this only saves a lookup.)
  request.headers.set(AUTH_USER_HEADER, userId ?? "");
  const response = withCookies(NextResponse.next({ request }), sessionResponse);
  const { pathname, search } = request.nextUrl;

  // Server Action submissions (POST with a Next-Action header) are not redirected: a
  // redirect response would break the action call. Every action checks the session itself
  // and returns a "session expired, sign in again" message instead.
  const isServerAction = request.method === "POST" && request.headers.has("next-action");

  if (!userId && isProtectedPath(pathname) && !isServerAction) {
    const url = request.nextUrl.clone();
    url.pathname = routes.login;
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }

  // Admin area: decided before any admin page renders. Learners get a plain 404 (the admin
  // area isn't advertised); reviewers may only use the review queue. The admin layouts and
  // every server action check again, and the database enforces it a third time.
  if (userId && (pathname === "/admin" || pathname.startsWith("/admin/")) && !isServerAction) {
    const roles = await staffRoles();
    if (!roles.length) return withCookies(NextResponse.rewrite(new URL("/__not-found", request.url), { status: 404 }), response);
    const reviewerArea = pathname === "/admin/reviews" || pathname.startsWith("/admin/reviews/");
    if (!roles.includes("admin") && !reviewerArea) {
      const url = request.nextUrl.clone();
      url.pathname = "/admin/reviews";
      url.search = "";
      return withCookies(NextResponse.redirect(url), response);
    }
  }

  // Signed-in users don't need the sign-in / registration pages. The learner layout
  // then sends anyone who hasn't finished onboarding to /onboarding.
  if (userId && (pathname === routes.login || pathname === routes.register) && !request.nextUrl.searchParams.has("resend")) {
    const url = request.nextUrl.clone();
    url.pathname = routes.dashboard;
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

/** Carries refreshed session cookies over to a rewrite/redirect response. */
function withCookies(target: NextResponse, source: NextResponse): NextResponse {
  for (const c of source.cookies.getAll()) target.cookies.set(c);
  return target;
}

export const config = {
  // Skip static assets and images.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?|css|js|wasm)$).*)"],
};
