// Release gate, part 2: the running application (routes, headers, server-rendered payloads).
//
// Drives a real browser (Playwright) against a running build that points at the STAGING
// project with the release-gate fixtures loaded:
//
//   npm run build && npm start        (or a deployed staging URL)
//   GATE_BASE_URL=http://localhost:3000 GATE_PASSWORD=… NEXT_PUBLIC_SUPABASE_URL=… NEXT_PUBLIC_SUPABASE_ANON_KEY=… \
//     node tests/release-gate/app-gate.mjs
//
// Exit code 0 only when every check passes.
import { createRequire } from "node:module";

import { createClient } from "@supabase/supabase-js";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const BASE = (process.env.GATE_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const password = process.env.GATE_PASSWORD;
if (!password || !process.env.NEXT_PUBLIC_SUPABASE_URL) {
  console.error("Set GATE_BASE_URL, GATE_PASSWORD, NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (staging only).");
  process.exit(2);
}
const results = [];
const check = (ok, label, detail = "") => {
  results.push({ ok: !!ok, label });
  console.log(`${ok ? "PASS" : "FAIL"} - ${label}${detail ? ` (${detail})` : ""}`);
};

// Learner B's ids, read by B itself through the API.
const api = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
await api.auth.signInWithPassword({ email: "gate-learner-b@thecodecorner.test", password });
const bSub = (await api.from("project_submissions").select("id").eq("status", "submitted").limit(1).single()).data;
const bFile = (await api.from("project_submission_files").select("id").limit(1).single()).data;
if (!bSub || !bFile) {
  console.error("Fixture data for learner B is missing. Re-run tests/release-gate/fixtures.sql.");
  process.exit(2);
}

const browser = await chromium.launch();
async function session(email) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  if (email) {
    await page.goto(`${BASE}/login`);
    await page.fill("input[name=email]", email);
    await page.fill("input[name=password]", password);
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 }), page.click("button:has-text('Sign in')")]);
  }
  const get = async (path, headers = {}) => {
    const r = await page.request.get(BASE + path, { maxRedirects: 0, headers });
    return { status: r.status(), location: r.headers()["location"] ?? "", headers: r.headers(), body: await r.text().catch(() => "") };
  };
  return { page, get };
}

// ---- Visitors -----------------------------------------------------------------------------------------------
const visitor = await session(null);
const home = await visitor.get("/");
const csp = home.headers["content-security-policy"] ?? "";
check(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/.test(csp) && !/'unsafe-eval'/.test(csp) && /frame-ancestors 'none'/.test(csp), "Content-Security-Policy is nonce-based and blocks framing");
check(home.headers["x-content-type-options"] === "nosniff", "X-Content-Type-Options: nosniff");
check(/max-age=\d+/.test(home.headers["strict-transport-security"] ?? ""), "Strict-Transport-Security is sent");
check(/strict-origin/.test(home.headers["referrer-policy"] ?? ""), "Referrer-Policy is set");
check(/camera=\(\)/.test(home.headers["permissions-policy"] ?? ""), "Permissions-Policy is set");
check(!home.headers["x-powered-by"], "no X-Powered-By header");
for (const path of ["/dashboard", "/learn/data-analyst", "/projects", "/certificates", "/profile", "/admin", `/downloads/submissions/${bFile.id}`]) {
  const r = await visitor.get(path);
  check(r.status === 307 && r.location.includes("/login"), `visitors are sent to sign-in from ${path.replace(bFile.id, ":id")}`, String(r.status));
}
const forgedVisitor = await visitor.get("/dashboard", { "x-tcc-auth-user": "11111111-1111-1111-1111-111111111111" });
check(forgedVisitor.status === 307, "a forged internal auth header doesn't sign anyone in");
const health = await visitor.get("/api/health");
check(health.status === 200 && JSON.parse(health.body).status === "ok" && !/key|secret|password|postgres/i.test(health.body), "health check is up and reveals nothing sensitive");
const unknownCert = await visitor.get(`/verify/${"0".repeat(32)}`);
check(unknownCert.status === 200 && /couldn.t|not|no certificate/i.test(unknownCert.body), "unknown certificate codes get a neutral page");
const support = await visitor.get("/support");
check(support.status === 200 && /forgot-password/.test(support.body), "the support page is public and links to self-service account help");

// ---- Learner A ---------------------------------------------------------------------------------------------------
const a = await session("gate-learner-a@thecodecorner.test");
const dash = await a.get("/dashboard");
check(dash.status === 200 && /no-store/.test(dash.headers["cache-control"] ?? ""), "private pages are not cacheable", dash.headers["cache-control"]);
for (const path of ["/admin", "/admin/learners", "/admin/lessons", "/admin/audit", "/admin/reviews", `/admin/reviews/${bSub.id}`, "/admin/settings", "/admin/exports/enrolments"]) {
  const r = await a.get(path);
  check(r.status === 404 && !/Ben Gate|gate-learner-b/.test(r.body), `learners get 404 for ${path.replace(bSub.id, ":id")}`, String(r.status));
}
const fileRoute = await a.get(`/downloads/submissions/${bFile.id}`);
check(fileRoute.status !== 200 && !/storage\/v1\/object\/sign/.test(fileRoute.location), "learner A cannot download learner B's submission file", `${fileRoute.status} ${fileRoute.location.replace(BASE, "")}`);
const forged = await a.get("/admin", { "x-tcc-auth-user": "00000000-0000-0000-0000-000000000000" });
check(forged.status === 404, "a forged internal auth header doesn't grant admin");
// Quiz in progress: the rendered page (HTML + server component payload) must not carry answers.
await a.page.goto(`${BASE}/learn/data-analyst/data-fundamentals/working-with-data/data-fundamentals-knowledge-check`);
await a.page.waitForLoadState("networkidle");
await a.page.locator("main h1").first().waitFor({ timeout: 30000 });
const start = a.page.locator("main button, main a").filter({ hasText: /^\s*(Start|Retake|Resume|Continue)/ }).first();
if (await start.count()) {
  await start.click();
  await a.page.waitForURL(/assessment\/[0-9a-f-]{36}$/, { timeout: 30000 }).catch(() => {});
}
const quizHtml = await a.page.content();
check(/assessment\/[0-9a-f-]{36}$/.test(a.page.url()) && !/is_correct|correct_option|accepted_answers|"explanation"|isCorrect/i.test(quizHtml), "an in-progress quiz page contains no answers or explanations");
// Open redirect.
const r1 = await session(null);
await r1.page.goto(`${BASE}/login?next=${encodeURIComponent("https://evil.example/")}`);
await r1.page.fill("input[name=email]", "gate-learner-a@thecodecorner.test");
await r1.page.fill("input[name=password]", password);
await Promise.all([r1.page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 }), r1.page.click("button:has-text('Sign in')")]);
check(new URL(r1.page.url()).origin === new URL(BASE).origin, "sign-in never redirects to another site");

// ---- Reviewer ------------------------------------------------------------------------------------------------------
const rv = await session("gate-reviewer@thecodecorner.test");
const q = await rv.get("/admin/reviews");
check(q.status === 200, "reviewer opens the review queue");
const ws = await rv.get(`/admin/reviews/${bSub.id}`);
check(ws.status === 200 && !/gate-learner-b@/.test(ws.body), "reviewer opens a submission without seeing the learner's email");
for (const path of ["/admin", "/admin/lessons", "/admin/learners", "/admin/xp", "/admin/certificates", "/admin/settings", "/admin/audit"]) {
  const r = await rv.get(path);
  check(r.status === 307 && r.location.endsWith("/admin/reviews"), `reviewer is limited to reviews (${path})`, `${r.status}`);
}
const rvExport = await rv.get("/admin/exports/enrolments");
check(rvExport.status !== 200, "reviewer cannot download exports", String(rvExport.status));

// ---- Admin --------------------------------------------------------------------------------------------------------------
const ad = await session("gate-admin@thecodecorner.test");
for (const path of ["/admin", "/admin/learners", "/admin/lessons", "/admin/audit", "/admin/reviews"]) {
  const r = await ad.get(path);
  check(r.status === 200, `admin opens ${path}`);
}
const exportCsv = await ad.get("/admin/exports/enrolments");
check(exportCsv.status === 200 && /private, no-store/.test(exportCsv.headers["cache-control"] ?? ""), "admin CSV exports are private");

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} application release-gate checks passed`);
process.exit(failed.length ? 1 : 0);
