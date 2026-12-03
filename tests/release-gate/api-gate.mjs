// Release gate, part 1: the database API as attackers see it.
//
// Signs in as the four fixture accounts (tests/release-gate/fixtures.sql) with the public
// anon key, exactly like a browser, and tries to read or change things they must not.
// Every check is a release blocker. Requires a STAGING project (never production):
//
//   NEXT_PUBLIC_SUPABASE_URL=… NEXT_PUBLIC_SUPABASE_ANON_KEY=… GATE_PASSWORD=… node tests/release-gate/api-gate.mjs
//
// Exit code 0 only when every check passes.
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const password = process.env.GATE_PASSWORD;
if (!url || !key || !password) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and GATE_PASSWORD (staging only).");
  process.exit(2);
}

const results = [];
const check = (ok, label, detail = "") => {
  results.push({ ok: !!ok, label });
  console.log(`${ok ? "PASS" : "FAIL"} - ${label}${detail ? ` (${detail})` : ""}`);
};
const refused = (r) => !!r.error || r.data === null || (Array.isArray(r.data) && r.data.length === 0);
const ZERO = "00000000-0000-0000-0000-000000000000";

async function signIn(email) {
  const c = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Sign-in failed for ${email}: ${error.message}. Did you load tests/release-gate/fixtures.sql?`);
  c.uid = data.user.id;
  return c;
}
const anon = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const env = (await anon().from("platform_settings").select("value").eq("key", "deployment_environment").maybeSingle()).data?.value;
if (env === "production") {
  console.error("Refusing to run: this project is marked production.");
  process.exit(2);
}

const A = await signIn("gate-learner-a@thecodecorner.test");
const B = await signIn("gate-learner-b@thecodecorner.test");
const R = await signIn("gate-reviewer@thecodecorner.test");
const M = await signIn("gate-admin@thecodecorner.test");
const V = anon();

// ---- Learner B's real records (read by B itself) --------------------------------------------------
const bSubs = (await B.from("project_submissions").select("id, status, project_id")).data ?? [];
const bSubmitted = bSubs.find((s) => s.status === "submitted");
const bDraft = bSubs.find((s) => s.status === "draft");
const bFiles = (await B.from("project_submission_files").select("id, storage_path, upload_status, submission_id")).data ?? [];
const bPending = bFiles.find((f) => f.submission_id === bDraft?.id);
const bProgress = (await B.from("lesson_progress").select("id, lesson_id")).data ?? [];
if (!bSubmitted || !bDraft || !bPending || !bProgress.length) {
  console.error("Fixture data for learner B is missing. Re-run tests/release-gate/fixtures.sql.");
  process.exit(2);
}
// Upload B's private draft file through the normal storage policy (owner, registered pending path).
const bytes = Buffer.concat([Buffer.from("PK\u0003\u0004", "latin1"), Buffer.alloc(4092, 7)]);
const up = await B.storage.from("project-submissions").upload(bPending.storage_path, bytes, { contentType: "application/octet-stream", upsert: true });
check(!up.error, "learner B can upload to their own registered draft slot", up.error?.message);
check(!(await B.storage.from("project-submissions").download(bPending.storage_path)).error, "learner B can read their own file");
const stray = await B.storage.from("project-submissions").upload(`${B.uid}/stray/${Date.now()}.xlsx`, bytes);
check(!!stray.error, "uploads to unregistered paths are refused");

// ---- Cross-learner reads (RLS ownership) -----------------------------------------------------------
for (const [table, col] of [
  ["profiles", "id"], ["learner_preferences", "user_id"], ["learner_tools", "user_id"], ["enrolments", "user_id"],
  ["lesson_progress", "user_id"], ["course_progress", "user_id"], ["assessment_attempts", "user_id"], ["exercise_attempts", "user_id"],
  ["exercise_hint_reveals", "user_id"], ["project_submissions", "user_id"], ["xp_transactions", "user_id"], ["user_achievements", "user_id"],
  ["certificates", "user_id"], ["reward_events", "user_id"], ["reward_notifications", "user_id"], ["learning_days", "user_id"],
  ["user_streaks", "user_id"], ["user_roles", "user_id"],
]) {
  check(refused(await A.from(table).select("*").eq(col, B.uid)), `learner A cannot read learner B's ${table}`);
}
check(refused(await A.from("project_submissions").select("*").eq("id", bSubmitted.id)), "learner A cannot read B's submission by id");
check(refused(await A.from("project_submission_files").select("*").eq("id", bPending.id)), "learner A cannot read B's file record by id");
check(refused(await A.from("lesson_progress").select("*").eq("id", bProgress[0].id)), "learner A cannot read B's progress row by id");
check(refused(await V.from("profiles").select("*")), "visitors read no profiles");

// ---- Cross-learner writes and object-level functions ---------------------------------------------------
check(refused(await A.from("profiles").update({ display_name: "x" }).eq("id", B.uid).select()), "learner A cannot edit B's profile");
check(refused(await A.from("project_submissions").update({ status: "passed" }).eq("id", bSubmitted.id).select()), "learner A cannot change B's submission");
for (const [fn, args] of [
  ["save_project_draft", { p_submission_id: bDraft.id, p_notes: "x", p_insight_summary: null, p_recommendations: null }],
  ["submit_project", { p_submission_id: bDraft.id, p_declaration: true }],
  ["remove_project_file", { p_file_id: bPending.id }],
  ["request_project_upload", { p_submission_id: bDraft.id, p_deliverable_id: ZERO, p_filename: "x.pbix", p_size: 10 }],
  ["get_assessment_attempt", { p_attempt_id: ZERO }],
]) {
  check(!!(await A.rpc(fn, args)).error, `learner A's ${fn} on B's records is refused`);
}

// ---- Private storage ---------------------------------------------------------------------------------------
check(!!(await A.storage.from("project-submissions").download(bPending.storage_path)).error, "learner A cannot download B's file");
check(!!(await A.storage.from("project-submissions").createSignedUrl(bPending.storage_path, 60)).error, "learner A cannot sign B's file path");
check(!(await A.storage.from("project-submissions").list(B.uid)).data?.length, "learner A cannot list B's folder");
check(!(await A.storage.from("project-submissions").remove([bPending.storage_path])).data?.length, "learner A cannot delete B's file");
check(!!(await V.storage.from("project-submissions").download(bPending.storage_path)).error, "visitors cannot download submission files");
const pub = await fetch(`${url}/storage/v1/object/public/project-submissions/${bPending.storage_path}`);
check(pub.status >= 400, "submission files have no public URL", String(pub.status));
check(!!(await V.storage.from("learning-resources").list("data-analyst")).data?.length === false, "visitors cannot list learning resources");

// ---- Progress, assessment and reward integrity ------------------------------------------------------------------
check(!!(await A.from("lesson_progress").insert({ user_id: A.uid, lesson_id: bProgress[0].lesson_id, status: "completed" })).error, "learners cannot write lesson completion");
check(refused(await A.from("course_progress").update({ percent_complete: 100 }).eq("user_id", A.uid).select()), "learners cannot set course progress");
check(refused(await A.from("enrolments").update({ status: "completed" }).eq("user_id", A.uid).select()), "learners cannot complete a path");
check(!!(await A.from("assessment_attempts").insert({ user_id: A.uid, assessment_id: ZERO, passed: true, percent: 100 })).error, "learners cannot insert a passed quiz attempt");
check(!!(await A.from("exercise_attempts").insert({ user_id: A.uid, exercise_id: ZERO, passed: true })).error, "learners cannot insert a passed SQL attempt");
check(!!(await A.rpc("record_sql_attempt", { p_exercise_id: ZERO, p_request_id: crypto.randomUUID(), p_sql: "select 1", p_status: "success", p_passed: true, p_feedback_code: "ok", p_meta: "{}", p_duration_ms: 1, p_issued_at: Math.floor(Date.now() / 1000), p_signature: "forged" })).error, "a forged SQL pass is refused");
check(!!(await A.from("project_submissions").insert({ user_id: A.uid, project_id: bSubmitted.project_id, status: "passed" })).error, "learners cannot create a passed submission");
check(!!(await A.from("xp_transactions").insert({ user_id: A.uid, amount: 9999, transaction_type: "adjustment", reason: "x" })).error, "learners cannot award themselves XP");
check(!!(await A.from("user_achievements").insert({ user_id: A.uid, achievement_id: ZERO })).error, "learners cannot award themselves achievements");
check(!!(await A.from("learning_days").insert({ user_id: A.uid, activity_date: "2026-01-01" })).error, "learners cannot add streak days");
check(!!(await A.from("certificates").insert({ user_id: A.uid, path_id: ZERO, certificate_number: "X", verification_code: "y", holder_name: "A", path_title: "P", completed_at: new Date().toISOString() })).error, "learners cannot create certificates");
const xp1 = (await A.from("xp_transactions").select("id")).data?.length ?? 0;
for (let i = 0; i < 3; i++) await A.rpc("sync_my_rewards");
check(((await A.from("xp_transactions").select("id")).data?.length ?? 0) === xp1, "replaying reward sync awards nothing");

// ---- Protected curriculum data -----------------------------------------------------------------------------------
check(refused(await A.from("assessment_question_keys").select("*")), "learners cannot read answer keys");
check(!!(await A.from("assessment_question_options").select("is_correct").limit(1)).error, "learners cannot read option correctness");
check(refused(await A.from("exercise_solutions").select("*")), "learners cannot read SQL model answers or expected results");
check(refused(await A.from("project_review_guides").select("*")), "learners cannot read reviewer guidance");
check(refused(await A.from("lessons").select("id").eq("status", "draft")), "learners cannot read draft lessons");
check(refused(await A.from("lessons").update({ title: "x" }).neq("id", ZERO).select()), "learners cannot edit lessons");
check(refused(await A.from("project_rubric_criteria").update({ weight: 1 }).neq("id", ZERO).select()), "learners cannot edit rubrics");
for (const fn of ["assessment_problems", "exercise_problems"]) check(!!(await A.rpc(fn, { [fn === "assessment_problems" ? "p_assessment_id" : "p_exercise_id"]: ZERO })).error, `learners cannot call ${fn}`);

// ---- Administration --------------------------------------------------------------------------------------------------
for (const [who, c] of [["learner", A], ["reviewer", R]]) {
  check(refused(await c.from("admin_audit_log").select("*")), `${who} cannot read the audit log`);
  check(!!(await c.rpc("admin_report")).error, `${who} cannot run admin reports`);
  check(!!(await c.rpc("admin_adjust_xp", { p_user_id: c.uid, p_amount: 500, p_reason: "promote myself" })).error, `${who} cannot adjust XP`);
  check(!!(await c.rpc("admin_set_user_role", { p_user_id: c.uid, p_role: "admin", p_grant: true, p_reason: "promote myself please" })).error, `${who} cannot grant roles`);
  check(!!(await c.from("user_roles").insert({ user_id: c.uid, role_id: "admin" })).error, `${who} cannot insert an admin role`);
  check(!!(await c.rpc("admin_correct_lesson_progress", { p_user_id: c.uid, p_lesson_id: bProgress[0].lesson_id, p_action: "complete", p_reason: "I finished it, honestly" })).error, `${who} cannot correct progress`);
  check(!!(await c.rpc("admin_export_learner_data", { p_user_id: B.uid, p_reason: "curious about Ben" })).error, `${who} cannot export learner data`);
  check(!!(await c.rpc("revoke_certificate", { p_certificate_id: ZERO, p_reason: "revoke someone" })).error, `${who} cannot revoke certificates`);
  check(refused(await c.from("xp_rules").update({ amount: 99999 }).neq("id", ZERO).select()), `${who} cannot change XP rules`);
  check(refused(await c.from("platform_settings").update({ value: "\"x\"" }).eq("key", "support_email").select()), `${who} cannot change settings`);
  check(!!(await c.from("achievements").insert({ slug: "hack", title: "Hack", criteria: {} })).error, `${who} cannot create achievements`);
}
check(!!(await A.rpc("start_project_review", { p_submission_id: bSubmitted.id })).error, "learners cannot review projects");

// ---- Reviewer least privilege (allowed) ------------------------------------------------------------------------------------
check(!refused(await R.from("project_submissions").select("id").eq("id", bSubmitted.id)), "reviewer can see a submitted project");
check(refused(await R.from("lessons").update({ title: "x" }).neq("id", ZERO).select()), "reviewer cannot edit curriculum");

// ---- Admin (allowed, audited) -------------------------------------------------------------------------------------------------
const rid = crypto.randomUUID();
const adj1 = await M.rpc("admin_adjust_xp", { p_user_id: A.uid, p_amount: 5, p_reason: "Release gate idempotency check", p_request_id: rid });
const adj2 = await M.rpc("admin_adjust_xp", { p_user_id: A.uid, p_amount: 5, p_reason: "Release gate idempotency check", p_request_id: rid });
check(!adj1.error && adj1.data === adj2.data, "admin XP adjustment is idempotent per request", adj1.error?.message);
const exp = await M.rpc("admin_export_learner_data", { p_user_id: B.uid, p_reason: "Release gate export check" });
check(!exp.error && exp.data?.profile?.id === B.uid, "admin can export a learner's data", exp.error?.message);
check(!refused(await M.from("admin_audit_log").select("id").eq("action", "learner.data_exported").limit(1)), "admin actions are in the audit log");

// ---- Certificate verification ---------------------------------------------------------------------------------------------------------
const unknown = await V.rpc("verify_certificate", { p_code: "0".repeat(32) });
check(!unknown.error && unknown.data === null, "unknown verification codes get a neutral answer");

// ---- Shared rate limiting cannot be driven from the browser -------------------------------------------------------------------------
check(!!(await V.rpc("rate_limit_hit", { p_key: "a".repeat(64), p_limit: 1, p_window_seconds: 60, p_issued_at: Math.floor(Date.now() / 1000), p_signature: "forged" })).error, "browsers cannot spend rate-limit quotas without the server signature");

// ---- Clean up the uploaded object (as its owner) ------------------------------------------------------------------------------------------
await B.storage.from("project-submissions").remove([bPending.storage_path]);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} API release-gate checks passed`);
process.exit(failed.length ? 1 : 0);
