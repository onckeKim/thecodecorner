import assert from "node:assert/strict";
import { test } from "node:test";

import { checkFileChoice, fileExtension, formatBytes, matchesSignature } from "../../src/lib/projects/files.ts";
import { outcomeProblem, scorePreview } from "../../src/lib/projects/review.ts";
import { primaryAction, projectGroup, projectState, type SubmissionSnapshot } from "../../src/lib/projects/state.ts";

let n = 0;
const sub = (status: SubmissionSnapshot["status"], number: number | null): SubmissionSnapshot => ({
  id: `s${++n}`, status, submissionNumber: number, submittedAt: number ? "2026-01-01" : null, reviewedAt: null, scorePercent: null, createdAt: "2026-01-01",
});

test("a project the learner can't reach yet is locked", () => {
  const r = projectState({ accessible: false, maxSubmissions: null, submissions: [] });
  assert.equal(r.state, "locked");
  assert.equal(r.canWork, false);
  assert.equal(primaryAction(r), null);
  assert.equal(projectGroup(r), "locked");
});

test("an untouched accessible project is available", () => {
  const r = projectState({ accessible: true, maxSubmissions: null, submissions: [] });
  assert.equal(r.state, "available");
  assert.equal(r.canWork, true);
  assert.equal(primaryAction(r)?.kind, "start");
  assert.equal(projectGroup(r), "available");
});

test("a draft is in progress and drafts don't count as submissions", () => {
  const r = projectState({ accessible: true, maxSubmissions: 2, submissions: [sub("draft", null)] });
  assert.equal(r.state, "draft");
  assert.equal(r.submissionsUsed, 0);
  assert.equal(r.submissionsRemaining, 2);
  assert.equal(primaryAction(r)?.label, "Continue draft");
  assert.equal(projectGroup(r), "action");
});

test("submitted and under review wait for the reviewer", () => {
  for (const status of ["submitted", "under_review"] as const) {
    const r = projectState({ accessible: true, maxSubmissions: null, submissions: [sub(status, 1)] });
    assert.equal(r.state, status);
    assert.equal(r.canWork, false);
    assert.equal(primaryAction(r)?.kind, "view");
    assert.equal(projectGroup(r), "review");
  }
});

test("changes requested allows a resubmission", () => {
  const r = projectState({ accessible: true, maxSubmissions: null, submissions: [sub("changes_requested", 1)] });
  assert.equal(r.state, "changes_requested");
  assert.equal(r.canWork, true);
  assert.equal(primaryAction(r)?.kind, "resubmit");
});

test("a resubmission draft after feedback is shown as a draft with history", () => {
  const r = projectState({ accessible: true, maxSubmissions: null, submissions: [sub("changes_requested", 1), sub("draft", null)] });
  assert.equal(r.state, "draft");
  assert.equal(r.history.length, 1);
  assert.equal(primaryAction(r)?.label, "Continue resubmission");
});

test("the submission limit closes a project that hasn't passed", () => {
  const r = projectState({ accessible: true, maxSubmissions: 2, submissions: [sub("changes_requested", 1), sub("not_passed", 2)] });
  assert.equal(r.state, "not_passed");
  assert.equal(r.submissionsRemaining, 0);
  assert.equal(r.canWork, false);
  assert.equal(r.closed, true);
  assert.equal(primaryAction(r)?.kind, "view");
  assert.equal(projectGroup(r), "closed");
});

test("passed wins over everything and stays passed even if access is lost", () => {
  const r = projectState({ accessible: false, maxSubmissions: null, submissions: [sub("changes_requested", 1), sub("passed", 2)] });
  assert.equal(r.state, "passed");
  assert.equal(r.latest?.submissionNumber, 2);
  assert.equal(r.canWork, false);
  assert.equal(projectGroup(r), "passed");
});

test("history is newest first", () => {
  const r = projectState({ accessible: true, maxSubmissions: null, submissions: [sub("changes_requested", 1), sub("not_passed", 3), sub("changes_requested", 2)] });
  assert.deepEqual(r.history.map((h) => h.submissionNumber), [3, 2, 1]);
});

test("file choice checks extension, macro workbooks, size and count", () => {
  const rules = { allowedExtensions: ["xlsx"], maxSizeBytes: 20 * 1024 * 1024, maxFiles: 1 };
  assert.equal(checkFileChoice({ name: "Analysis.XLSX", size: 1000 }, rules, 0), null);
  assert.match(checkFileChoice({ name: "analysis.xlsm", size: 1000 }, rules, 0)!, /Macro-enabled/);
  assert.match(checkFileChoice({ name: "virus.exe", size: 1000 }, rules, 0)!, /aren't accepted/);
  assert.match(checkFileChoice({ name: "noext", size: 1000 }, rules, 0)!, /no extension/);
  assert.match(checkFileChoice({ name: "big.xlsx", size: 21 * 1024 * 1024 }, rules, 0)!, /limit is 20 MB/);
  assert.match(checkFileChoice({ name: "empty.xlsx", size: 0 }, rules, 0)!, /empty/);
  assert.match(checkFileChoice({ name: "second.xlsx", size: 10 }, rules, 1)!, /Remove the current file/);
  assert.equal(fileExtension("report.final.PBIX"), "pbix");
  assert.equal(formatBytes(52428800), "50 MB");
});

test("file signatures are matched on the first bytes", () => {
  assert.equal(matchesSignature(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14]), "504b0304"), true);
  assert.equal(matchesSignature(new Uint8Array([0x4d, 0x5a, 0x90, 0x00]), "504b0304"), false); // a renamed .exe
  assert.equal(matchesSignature(new Uint8Array([0x25, 0x50]), "25504446"), false); // too short
  assert.equal(matchesSignature(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "ffd8ff"), true);
  assert.equal(matchesSignature(new Uint8Array([1, 2]), "zz"), false);
});

test("score preview: awarded / available × 100", () => {
  const criteria = [
    { id: "a", title: "Prep", maxPoints: 20, minPoints: null },
    { id: "b", title: "Analysis", maxPoints: 30, minPoints: 10 },
    { id: "c", title: "Visual", maxPoints: 20, minPoints: null },
  ];
  const p = scorePreview(criteria, { a: 15, b: 25, c: 10 }, 70);
  assert.equal(p.percent, 71.43);
  assert.equal(p.meetsPassMark, true);
  assert.equal(outcomeProblem("passed", p, 70, ""), null);
  assert.equal(scorePreview(criteria, { a: 15, b: 25 }, 70).percent, null);
  assert.match(outcomeProblem("passed", scorePreview(criteria, { a: 15, b: 25 }, 70), 70, "")!, /every criterion/);
  assert.deepEqual(scorePreview(criteria, { a: 21, b: 2.5, c: 1 }, 70).invalid, ["Prep", "Analysis"]);
  const low = scorePreview(criteria, { a: 20, b: 9, c: 20 }, 70);
  assert.deepEqual(low.belowMinimum, ["Analysis"]);
  assert.match(outcomeProblem("passed", low, 70, "")!, /minimum score/);
  assert.match(outcomeProblem("passed", scorePreview(criteria, { a: 10, b: 10, c: 10 }, 70), 70, "")!, /at least 70%/);
  assert.match(outcomeProblem("changes_requested", p, 70, "  ")!, /Explain/);
  assert.equal(outcomeProblem("changes_requested", p, 70, "Fix the dates"), null);
});

test("project events appear in recent activity once, and a pass replaces the lesson-completed item", async () => {
  const { recentActivity } = await import("../../src/server/progress/insights.ts");
  const lesson = { id: "L1", slug: "proj", title: "Project: Mzansi", isRequired: true, completionType: "project" };
  const path = { id: "P", slug: "da", title: "DA", courses: [{ id: "C", slug: "excel", title: "Excel", modules: [{ id: "M", slug: "m", title: "M", lessons: [lesson] }] }] };
  const records = new Map([["L1", { status: "completed", startedAt: "2026-01-01T00:00:00Z", completedAt: "2026-01-05T00:00:00Z" }]]);
  const projects = [
    { submissionId: "start-x", title: "Mzansi", lessonId: "L1", status: "started" as const, at: "2026-01-01T00:00:00Z" },
    { submissionId: "s1", title: "Mzansi", lessonId: "L1", status: "changes_requested" as const, at: "2026-01-03T00:00:00Z" },
    { submissionId: "s2", title: "Mzansi", lessonId: "L1", status: "passed" as const, at: "2026-01-05T00:00:00Z" },
  ];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const items = recentActivity(path as any, records as any, { projects, limit: 10 });
  assert.deepEqual(items.map((i) => i.kind), ["project_passed", "project_changes_requested", "project_started"]);
  assert.equal(items.filter((i) => i.kind === "lesson_completed").length, 0);
});

test("plain-text check accepts SQL text and rejects binaries", async () => {
  const { isPlainText } = await import("../../src/lib/projects/files.ts");
  const enc = (t: string) => new TextEncoder().encode(t);
  assert.equal(isPlainText(enc("-- Question 1: Monthly revenue\nSELECT strftime('%Y-%m', transaction_date) AS month,\n\tSUM(net_sales)\nFROM sales GROUP BY 1;\r\n")), true);
  assert.equal(isPlainText(enc("-- Café “quotes” ✓\nSELECT 1;")), true);
  assert.equal(isPlainText(enc("SELECT 'é'").subarray(0, 9)), true); // sample cut mid-character
  assert.equal(isPlainText(new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03])), false); // executable header
  assert.equal(isPlainText(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])), false); // zip (xlsx/pbix)
  assert.equal(isPlainText(new Uint8Array([0xff, 0xfe, 0x41, 0x00])), false); // UTF-16
  assert.equal(isPlainText(new Uint8Array([])), false);
});

test("path completion appears once in recent activity, ahead of other events at the same time", async () => {
  const { recentActivity } = await import("../../src/server/progress/insights.ts");
  const path = { id: "P", slug: "da", title: "Data Analyst", courses: [] };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const items = recentActivity(path as any, new Map() as any, { enrolledAt: "2026-01-01T00:00:00Z", pathCompletedAt: "2026-03-01T00:00:00Z", limit: 5 });
  assert.deepEqual(items.map((i) => i.kind), ["path_completed", "enrolled"]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  assert.equal(recentActivity(path as any, new Map() as any, { pathCompletedAt: null }).length, 0);
});
