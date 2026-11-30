// Unit tests for the Phase 6 SQL engine: statement policy, error translation, result
// comparison and the sandboxed executor (real sql.js, same as grading). Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

const { checkSqlPolicy } = await import("../../src/lib/sql/policy.ts");
const { friendlySqlError } = await import("../../src/lib/sql/errors.ts");
const { compareResults } = await import("../../src/lib/sql/compare.ts");
const { executeSandboxed } = await import("../../src/server/sql/executor.ts");
const { DATASET_SQL } = await import("../../src/server/sql/datasets.generated.ts");
const UBUNTU = DATASET_SQL["ubuntu-logistics@1"]!.sql;

test("policy allows read-only queries", () => {
  for (const sql of [
    "SELECT * FROM customers",
    "select * from customers;",
    "  WITH t AS (SELECT 1 AS x) SELECT x FROM t;  ",
    "SELECT 'drop table; delete' AS s",
    'SELECT "update" FROM t',
    "SELECT replace(customer_name, 'a', 'b') FROM customers",
    "-- comment with ; DROP\nSELECT 1",
    "VALUES (1), (2)",
  ]) assert.equal(checkSqlPolicy(sql).ok, true, sql);
});

test("policy blocks writes, schema changes and engine features", () => {
  const blocked = [
    "INSERT INTO customers VALUES (1)", "UPDATE shipments SET revenue = 0", "DELETE FROM shipments", "DROP TABLE customers",
    "ALTER TABLE customers ADD x", "CREATE TABLE x (a)", "ATTACH DATABASE 'x' AS y", "DETACH y", "PRAGMA writable_schema = 1",
    "pragma query_only = 0", "VACUUM", "BEGIN", "COMMIT", "REPLACE INTO customers VALUES (1)", "EXPLAIN SELECT 1",
    "WITH x AS (SELECT 1) DELETE FROM customers", "SELECT load_extension('evil')", "SELECT * FROM sqlite_master",
    "SELECT * FROM \"sqlite_schema\"", "SELECT * FROM pragma_table_info('customers')", "sElEcT 1; dRoP TABLE customers",
  ];
  for (const sql of blocked) assert.equal(checkSqlPolicy(sql).ok, false, sql);
});

test("policy allows only one statement, whatever the disguise", () => {
  for (const sql of [
    "SELECT 1; SELECT 2",
    "SELECT 1;\n/* hidden */ DELETE FROM shipments",
    "SELECT 1; -- \n DROP TABLE x",
    "SELECT 1 /* ; */ ; UPDATE x SET y = 1",
    "SELECT ';'; SELECT 2",
  ]) {
    const r = checkSqlPolicy(sql);
    assert.equal(r.ok, false, sql);
  }
  assert.equal(checkSqlPolicy("SELECT 1;;").ok, true, "trailing semicolons are fine");
});

test("policy rejects empty, unterminated and over-long input", () => {
  assert.equal((checkSqlPolicy("   -- just a comment") as { code: string }).code, "empty");
  assert.equal((checkSqlPolicy("SELECT 'oops") as { code: string }).code, "unterminated");
  assert.equal((checkSqlPolicy("SELECT 1 /* open") as { code: string }).code, "unterminated");
  assert.equal((checkSqlPolicy("SELECT " + "1,".repeat(3000) + "1") as { code: string }).code, "too_long");
});

test("SQLite errors become safe, learner-friendly messages", () => {
  assert.equal(friendlySqlError("no such table: customer").code, "unknown_table");
  assert.match(friendlySqlError("no such column: revnue").message, /revnue/);
  assert.equal(friendlySqlError('near "FORM": syntax error').code, "syntax");
  assert.equal(friendlySqlError("ambiguous column name: branch_id").code, "ambiguous_column");
  assert.equal(friendlySqlError("misuse of aggregate: SUM()").code, "grouping");
  assert.equal(friendlySqlError("something /var/task/node_modules internal").message.includes("/var"), false, "never echoes internals");
});

const E = { columns: ["branch_name", "total_revenue"], rows: [["A", 300.5], ["B", 200], ["C", 100.25]] };
test("exact ordered result passes; wrong order fails only when order matters", () => {
  assert.equal(compareResults(E, E, { orderMatters: true }).passed, true);
  const shuffled = { ...E, rows: [E.rows[1]!, E.rows[0]!, E.rows[2]!] };
  assert.equal(compareResults(shuffled, E, { orderMatters: true }).code, "wrong_order");
  assert.equal(compareResults(shuffled, E, { orderMatters: false }).passed, true);
});

test("columns: missing fail, extra follows configuration, aliases matter in names mode", () => {
  assert.equal(compareResults({ columns: ["branch_name"], rows: [["A"], ["B"], ["C"]] }, E).code, "missing_column");
  const extra = { columns: ["branch_name", "total_revenue", "x"], rows: E.rows.map((r) => [...r, 1]) };
  assert.equal(compareResults(extra, E).code, "extra_columns");
  assert.equal(compareResults(extra, E, { allowExtraColumns: true }).passed, true);
  assert.equal(compareResults({ columns: ["BRANCH_NAME", "Total_Revenue"], rows: E.rows }, E).passed, true, "names are case-insensitive");
  assert.equal(compareResults({ columns: ["a", "b"], rows: E.rows }, E, { columnMatch: "position" }).passed, true, "position mode ignores names");
  assert.equal(compareResults({ columns: ["total_revenue", "branch_name"], rows: E.rows.map(([a, b]) => [b, a]) }, E).passed, true, "column order doesn't matter in names mode");
});

test("row counts, duplicates and NULLs are detected", () => {
  assert.equal(compareResults({ ...E, rows: E.rows.slice(0, 2) }, E).code, "too_few_rows");
  assert.equal(compareResults({ ...E, rows: [...E.rows, ["D", 1]] }, E).code, "too_many_rows");
  assert.equal(compareResults({ ...E, rows: [...E.rows, E.rows[0]!] }, E).code, "duplicates");
  assert.equal(compareResults({ ...E, rows: [...E.rows, E.rows[0]!] }, E, { ignoreDuplicates: true }).passed, true);
  const withNull = { columns: ["name", "delivered"], rows: [["A", null], ["B", "2025-01-02"]] };
  assert.equal(compareResults({ ...withNull, rows: [["A", ""], ["B", "2025-01-02"]] }, withNull).passed, false, "NULL is not ''");
  assert.equal(compareResults({ ...withNull, rows: [["A", "NULL"], ["B", "2025-01-02"]] }, withNull).passed, false, "NULL is not 'NULL'");
  assert.equal(compareResults({ columns: ["n"], rows: [[0]] }, { columns: ["n"], rows: [[null]] }).passed, false, "NULL is not 0");
  assert.equal(compareResults({ ...withNull, rows: [["A", "2025-01-01"], ["B", "2025-01-02"]] }, withNull).code, "null_mismatch");
  assert.equal(compareResults({ ...E, rows: [] }, E).code, "missing_rows_empty");
});

test("numeric tolerance and text case", () => {
  const exp = { columns: ["v"], rows: [[1250.5]] };
  assert.equal(compareResults({ columns: ["v"], rows: [[1250.500000001]] }, exp).passed, true);
  assert.equal(compareResults({ columns: ["v"], rows: [["1250.50"]] }, exp).passed, true, "numeric text vs number");
  assert.equal(compareResults({ columns: ["v"], rows: [[1250.51]] }, exp, { numericTolerance: 0.005 }).passed, false, "no excessive tolerance");
  assert.equal(compareResults({ columns: ["v"], rows: [[1251]] }, exp, { numericTolerance: 0.01 }).passed, false);
  const t = { columns: ["s"], rows: [["Delivered"]] };
  assert.equal(compareResults({ columns: ["s"], rows: [["delivered"]] }, t).passed, false, "case-sensitive by default");
  assert.equal(compareResults({ columns: ["s"], rows: [["delivered"]] }, t, { caseSensitive: false }).passed, true);
});

test("feedback never reveals expected values", () => {
  const exp = { columns: ["customer_name"], rows: [["Secret Customer"]] };
  const out = compareResults({ columns: ["customer_name"], rows: [["Other"]] }, exp);
  assert.equal(out.message.includes("Secret"), false);
});

test("sandbox: valid, empty and NULL results", async () => {
  const r = await executeSandboxed(UBUNTU, "SELECT branch_id, branch_name FROM branches WHERE branch_id <= 2 ORDER BY branch_id");
  assert.ok(r.ok);
  assert.deepEqual(r.ok && r.rows, [[1, "Johannesburg Hub"], [2, "Pretoria Depot"]]);
  const empty = await executeSandboxed(UBUNTU, "SELECT * FROM shipments WHERE revenue < 0");
  assert.ok(empty.ok && empty.rows.length === 0 && empty.columns.length === 10, "empty result keeps its columns");
  const nulls = await executeSandboxed(UBUNTU, "SELECT delivery_date FROM shipments WHERE delivery_date IS NULL LIMIT 1");
  assert.ok(nulls.ok && nulls.rows[0]![0] === null, "NULL stays NULL");
});

test("sandbox: row limit, timeout, errors and isolation", async () => {
  const limited = await executeSandboxed(UBUNTU, "SELECT * FROM shipments", { maxRows: 50 });
  assert.ok(limited.ok && limited.rows.length === 50 && limited.truncated);
  const started = Date.now();
  const slow = await executeSandboxed(UBUNTU, "SELECT count(*) FROM shipments a, shipments b, shipments c, shipments d", { timeoutMs: 1000 });
  assert.equal(!slow.ok && slow.kind, "timeout");
  assert.ok(Date.now() - started < 4500, "terminated promptly");
  const col = await executeSandboxed(UBUNTU, "SELECT revnue FROM shipments");
  assert.equal(!col.ok && friendlySqlError(col.message).code, "unknown_column");
  for (const table of ["profiles", "lesson_progress", "assessment_question_keys", "auth.users"]) {
    const r = await executeSandboxed(UBUNTU, `SELECT * FROM ${table}`);
    assert.equal(r.ok, false, `no application table ${table}`);
  }
  const write = await executeSandboxed(UBUNTU, "DELETE FROM shipments");
  assert.equal(!write.ok && friendlySqlError(write.message).code, "read_only", "the engine refuses writes even if the policy were bypassed");
});

test("equivalent SQL produces a passing result", async () => {
  const expected = await executeSandboxed(UBUNTU, "SELECT b.branch_name, SUM(s.revenue) AS total_revenue FROM branches b JOIN shipments s ON s.branch_id = b.branch_id GROUP BY b.branch_name ORDER BY total_revenue DESC");
  const learner = await executeSandboxed(UBUNTU, "with t as (select branch_id, sum(revenue) total_revenue from shipments group by branch_id)\nselect BRANCH_NAME, round(total_revenue, 2) as total_revenue from t join branches using (branch_id) order by 2 desc");
  assert.ok(expected.ok && learner.ok);
  if (expected.ok && learner.ok) assert.equal(compareResults(learner, expected, { orderMatters: true, numericTolerance: 0.01 }).passed, true);
});
