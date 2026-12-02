// Unit tests for Phase 10 admin helpers (authorisation, validation and auditing are tested in
// the database suite and the browser/API scenarios). Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

const { slugify, SLUG_RE, REORDER_TABLES, STATUS_ENTITIES } = await import("../../src/server/admin/common.ts");
const { csvCell, toCsv } = await import("../../src/lib/admin/csv.ts");
const { RESOURCE_TYPES } = await import("../../src/server/admin/resource-types.ts");
const { contentBlock, parseContent } = await import("../../src/lib/content/blocks.ts");

test("slugs are generated safely from titles", () => {
  assert.equal(slugify("Revenue by Branch!"), "revenue-by-branch");
  assert.equal(slugify("  Données & Café  "), "donnees-and-cafe");
  assert.equal(slugify("SQL 101: SELECT * FROM x"), "sql-101-select-from-x");
  assert.equal(slugify("---"), "");
  assert.ok(slugify("a".repeat(200)).length <= 80);
  for (const s of ["revenue-by-branch", "sql-101", "a"]) assert.ok(SLUG_RE.test(s), s);
  for (const s of ["Revenue", "a--b", "-a", "a-", "a_b", "a b", ""]) assert.ok(!SLUG_RE.test(s), s);
});

test("CSV exports quote cells and neutralise formulas", () => {
  assert.equal(csvCell('He said "hi"'), '"He said ""hi"""');
  assert.equal(csvCell("=HYPERLINK(\"x\")"), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell("+27 82"), '"\'+27 82"');
  assert.equal(csvCell("-5"), '"\'-5"');
  assert.equal(csvCell("@SUM(A1)"), '"\'@SUM(A1)"');
  assert.equal(csvCell(null), '""');
  assert.equal(csvCell(42), '"42"');
  assert.equal(toCsv(["a", "b"], [[1, "x,y"]]), '"a","b"\r\n"1","x,y"\r\n');
});

test("only curriculum lists can be reordered", () => {
  assert.ok(REORDER_TABLES.includes("lessons"));
  assert.ok(!(REORDER_TABLES as readonly string[]).includes("user_roles"));
  assert.ok(!(REORDER_TABLES as readonly string[]).includes("xp_transactions"));
  assert.deepEqual(Object.keys(STATUS_ENTITIES).sort(), ["achievement", "assessment", "course", "exercise", "lesson", "module", "path", "project"]);
});

test("resource uploads: allowed types have a stored format, MIME and a content check", () => {
  assert.ok(!("exe" in RESOURCE_TYPES) && !("html" in RESOURCE_TYPES) && !("svg" in RESOURCE_TYPES) && !("js" in RESOURCE_TYPES), "no executable or scriptable types");
  for (const [ext, t] of Object.entries(RESOURCE_TYPES)) {
    assert.ok(t.magic || t.text, `${ext} is checked by signature or as plain text`);
    assert.match(t.mime, /^[a-z]+\/[a-z0-9.+-]+$/, ext);
  }
});

test("content blocks are validated with the renderer's schema (what the editor saves)", () => {
  assert.equal(contentBlock.safeParse({ type: "image", src: "https://example.com/a.png", alt: "" }).success, false, "alt text required");
  assert.equal(contentBlock.safeParse({ type: "image", src: "http://example.com/a.png", alt: "x" }).success, false, "https only");
  assert.equal(contentBlock.safeParse({ type: "link", url: "javascript:alert(1)", title: "x" }).success, false, "no javascript: links");
  assert.equal(contentBlock.safeParse({ type: "html", html: "<script>" }).success, false, "no unsupported types");
  assert.equal(contentBlock.safeParse({ type: "code", language: "sql", code: "SELECT 1;" }).success, true);
  assert.equal(parseContent([{ type: "paragraph", text: "ok" }, { type: "paragraph", text: "" }]).invalidCount, 1);
});
