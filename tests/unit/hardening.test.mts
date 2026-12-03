// Phase 11 hardening: content security policy, log redaction and layered SQL sandbox defences.
// Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

const { buildCsp, makeNonce } = await import("../../src/lib/security/csp.ts");
const { sanitizeFields } = await import("../../src/server/observability/log.ts");
const { checkSqlPolicy, SQL_LIMITS } = await import("../../src/lib/sql/policy.ts");
const { executeSandboxed } = await import("../../src/server/sql/executor.ts");
const { DATASET_SQL } = await import("../../src/server/sql/datasets.generated.ts");
const UBUNTU = DATASET_SQL["ubuntu-logistics@1"]!.sql;

test("CSP: nonce-based scripts, no eval or inline script, no framing", () => {
  const csp = buildCsp({ nonce: "abc123", supabaseUrl: "https://example.supabase.co" });
  const d = Object.fromEntries(csp.split("; ").map((x) => [x.split(" ")[0], x.split(" ").slice(1)]));
  assert.deepEqual(d["script-src"], ["'self'", "'nonce-abc123'", "'strict-dynamic'", "'wasm-unsafe-eval'"]);
  assert.ok(!csp.includes("'unsafe-eval'"));
  assert.ok(!d["script-src"].includes("'unsafe-inline'"));
  assert.deepEqual(d["frame-ancestors"], ["'none'"]);
  assert.deepEqual(d["object-src"], ["'none'"]);
  assert.deepEqual(d["connect-src"], ["'self'", "https://example.supabase.co", "wss://example.supabase.co"]);
  assert.deepEqual(d["frame-src"], ["https://www.youtube-nocookie.com", "https://player.vimeo.com"]);
  assert.ok(csp.endsWith("upgrade-insecure-requests"));
});

test("CSP: development allows eval for tooling; http and bad URLs don't widen the policy", () => {
  assert.ok(buildCsp({ nonce: "n", dev: true }).includes("'unsafe-eval'"));
  assert.ok(!buildCsp({ nonce: "n", https: false }).includes("upgrade-insecure-requests"));
  const bad = buildCsp({ nonce: "n", supabaseUrl: "not a url" });
  assert.match(bad, /connect-src 'self';/);
});

test("CSP nonces are random and base64", () => {
  const a = makeNonce(), b = makeNonce();
  assert.notEqual(a, b);
  assert.match(a, /^[A-Za-z0-9+/]{22}==$/);
});

test("logs never carry secrets, personal data or learner content", () => {
  const out = sanitizeFields({
    password: "hunter2", accessToken: "t", SQL_GRADER_SECRET: "s", authorization: "Bearer x", cookie: "c", email: "a@b.c",
    signature: "sig", sql: "SELECT secret FROM t", answer: "42", content: "lesson text", filename: "cv.pdf",
    code: "P0001", status: 429, rule: "loginIp", nested: { a: 1 }, long: "x".repeat(500),
  });
  for (const k of ["password", "accessToken", "SQL_GRADER_SECRET", "authorization", "cookie", "email", "signature", "sql", "answer", "content", "filename"]) {
    assert.equal(out[k], "[redacted]", k);
  }
  assert.equal(out.code, "P0001");
  assert.equal(out.status, 429);
  assert.equal(out.rule, "loginIp");
  assert.equal(out.nested, "[omitted]");
  assert.ok(String(out.long).length <= 161);
});

test("SQL policy: comment, separator and case tricks are still one read-only statement or refused", () => {
  for (const sql of [
    "/* harmless */ DELETE FROM shipments",
    "-- just a comment\nDROP TABLE shipments",
    "SELECT 1;--\nDROP TABLE shipments",
    "SELECT 1; /* */ ; DELETE FROM shipments",
    "sElEcT 1; dElEtE fRoM shipments",
    "AtTaCh DATABASE 'x' AS y",
    "pragma query_only = OFF",
    "BEGIN TRANSACTION",
    "COMMIT",
    "ROLLBACK",
    "SAVEPOINT s",
    "RELEASE s",
    "WITH x AS (SELECT 1) DELETE FROM shipments",
    "SELECT * FROM shipments; SELECT * FROM customers",
  ]) {
    assert.equal(checkSqlPolicy(sql).ok, false, sql);
  }
});

test("SQL sandbox: the engine itself refuses writes even if the statement filter were bypassed", async () => {
  // Layer 2 (engine): the database is query_only, so every write fails on its own.
  for (const sql of ["DELETE FROM shipments", "DROP TABLE shipments", "INSERT INTO branches (branch_id) VALUES ('X')", "UPDATE shipments SET revenue = 0", "CREATE TABLE t (x)"]) {
    const r = await executeSandboxed(UBUNTU, sql);
    assert.equal(r.ok, false, sql);
    assert.match(r.ok ? "" : r.message, /readonly/, sql);
  }
  // Only the first statement of any input is ever executed, so a chained write can't run, and
  // every query gets a fresh in-memory database (nothing persists between runs).
  const chained = await executeSandboxed(UBUNTU, "PRAGMA query_only = OFF; DELETE FROM shipments");
  assert.ok(chained.ok);
  const after = await executeSandboxed(UBUNTU, "SELECT count(*) FROM shipments");
  assert.ok(after.ok && Number(after.rows[0]![0]) > 0);
  // Extension loading and file access functions don't exist in the WebAssembly build.
  for (const sql of ["SELECT load_extension('x')", "SELECT readfile('/etc/passwd')", "SELECT writefile('/tmp/x', 'y')"]) {
    const r = await executeSandboxed(UBUNTU, sql);
    assert.equal(r.ok, false, sql);
  }
});

test("SQL sandbox: only the synthetic training tables exist", async () => {
  const r = await executeSandboxed(UBUNTU, "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name");
  assert.ok(r.ok);
  assert.deepEqual(r.rows.map((x) => x[0]), ["branches", "customers", "shipments"]);
});

test("SQL sandbox: runaway, huge and expensive queries are stopped or capped", async () => {
  const runaway = await executeSandboxed(UBUNTU, "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT max(x) FROM c");
  assert.equal(runaway.ok, false);
  const cartesian = await executeSandboxed(UBUNTU, "SELECT a.shipment_id FROM shipments a, shipments b, shipments c");
  assert.ok(!cartesian.ok || cartesian.rows.length <= SQL_LIMITS.maxGradingRows);
  const big = await executeSandboxed(UBUNTU, "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c LIMIT 200000) SELECT x FROM c");
  assert.ok(big.ok && big.rows.length <= SQL_LIMITS.maxGradingRows);
});

test("SQL sandbox: valid learning queries keep working", async () => {
  for (const sql of [
    "SELECT * FROM shipments LIMIT 5",
    "SELECT branch_id, count(*) AS n, round(avg(revenue), 2) AS avg_revenue FROM shipments GROUP BY branch_id HAVING n > 1 ORDER BY n DESC",
    "SELECT s.shipment_id, b.branch_name FROM shipments s JOIN branches b ON b.branch_id = s.branch_id WHERE s.status = 'Delivered' LIMIT 10",
    "WITH t AS (SELECT status, count(*) AS n FROM shipments GROUP BY status) SELECT * FROM t ORDER BY n DESC",
    "SELECT DISTINCT destination FROM shipments ORDER BY destination",
  ]) {
    assert.equal(checkSqlPolicy(sql).ok, true, sql);
    const r = await executeSandboxed(UBUNTU, sql);
    assert.ok(r.ok && r.rows.length > 0, sql);
  }
});
