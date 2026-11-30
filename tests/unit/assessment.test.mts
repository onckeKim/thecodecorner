// Unit tests for Phase 5 assessment-state logic (scoring itself is tested in the database
// suite, because only the database scores attempts). Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

const { assessmentState, formatPercent, secondsRemaining, formatClock } = await import("../../src/lib/assessment/state.ts");
const { recentActivity } = await import("../../src/server/progress/insights.ts");

let n = 0;
const attempt = (extra: Record<string, unknown> = {}) => ({
  id: `a${++n}`, attemptNumber: n, status: "submitted", percent: 50, passed: false, pointsEarned: 5, pointsAvailable: 10,
  startedAt: "2026-12-01T10:00:00Z", expiresAt: null, submittedAt: "2026-12-01T10:10:00Z", submissionReason: "learner", ...extra,
});
const now = new Date("2026-12-01T12:00:00Z");

test("not started with no attempts", () => {
  const s = assessmentState(null, [], now);
  assert.equal(s.kind, "not_started");
  assert.equal(s.canStart, true);
  assert.equal(s.bestPercent, null);
  assert.equal(s.attemptsRemaining, null, "null max = unlimited");
});

test("an active attempt is resumable; an expired one is not", () => {
  const active = assessmentState(3, [attempt({ status: "in_progress", percent: null, passed: null, submittedAt: null, expiresAt: "2026-12-01T12:05:00Z" })], now);
  assert.equal(active.kind, "in_progress");
  assert.ok(active.activeAttempt);
  const expired = assessmentState(3, [attempt({ status: "in_progress", percent: null, passed: null, submittedAt: null, expiresAt: "2026-12-01T11:59:00Z" })], now);
  assert.equal(expired.activeAttempt, null);
  assert.equal(expired.attemptsUsed, 1, "expired attempts still count towards the limit");
  assert.equal(expired.kind, "retry_available");
});

test("failed attempts with attempts left offer a retry; none left means exhausted", () => {
  n = 0;
  const twoFails = [attempt({ percent: 40 }), attempt({ percent: 60 })];
  assert.equal(assessmentState(3, twoFails, now).kind, "retry_available");
  assert.equal(assessmentState(3, twoFails, now).attemptsRemaining, 1);
  const exhausted = assessmentState(2, twoFails, now);
  assert.equal(exhausted.kind, "attempts_exhausted");
  assert.equal(exhausted.canStart, false);
  assert.equal(exhausted.attemptsRemaining, 0);
});

test("best score is the highest submitted percentage; history is newest first", () => {
  n = 0;
  const s = assessmentState(null, [attempt({ percent: 55 }), attempt({ percent: 85, passed: true }), attempt({ percent: 68 })], now);
  assert.equal(s.bestPercent, 85);
  assert.deepEqual(s.history.map((a) => a.attemptNumber), [3, 2, 1]);
});

test("a later failed retake never removes a pass", () => {
  n = 0;
  const s = assessmentState(null, [attempt({ percent: 80, passed: true }), attempt({ percent: 60, passed: false })], now);
  assert.equal(s.passed, true);
  assert.equal(s.kind, "passed");
  assert.equal(s.canStart, true, "practice retakes stay available when attempts allow");
});

test("in-progress attempts are never listed as results", () => {
  n = 0;
  const s = assessmentState(null, [attempt(), attempt({ status: "in_progress", percent: null, passed: null, submittedAt: null })], now);
  assert.equal(s.history.length, 1);
});

test("percentages display exactly the stored value that decided pass/fail", () => {
  assert.equal(formatPercent(70), "70%");
  assert.equal(formatPercent(66.67), "66.67%");
  assert.equal(formatPercent(69.5), "69.5%");
  assert.equal(formatPercent(null), "–");
  assert.equal(formatPercent(Number.NaN), "–");
});

test("timer uses server time, not the browser clock", () => {
  // Browser clock 10 minutes fast: remaining time must still follow the server.
  const loadedAt = new Date("2026-12-01T12:10:00Z").getTime();
  const left = secondsRemaining("2026-12-01T12:05:00Z", "2026-12-01T12:00:00Z", loadedAt, loadedAt + 30_000);
  assert.equal(left, 270);
  assert.equal(secondsRemaining("2026-12-01T12:00:00Z", "2026-12-01T12:05:00Z", loadedAt, loadedAt), 0, "never negative");
  assert.equal(formatClock(270), "4:30");
});

test("recent activity reports passed assessments instead of duplicating the lesson", () => {
  const L = (id: string, extra = {}) => ({ id, slug: id, title: id, summary: null, lessonType: "reading", completionType: "manual", estimatedMinutes: 5, xpReward: 0, sortOrder: 0, status: "published", isRequired: true, ...extra });
  const path = { id: "p", slug: "p", title: "P", summary: null, description: null, level: null, estimatedHours: null, icon: null, status: "published",
    courses: [{ id: "c", slug: "c", title: "C", summary: null, description: null, level: null, estimatedHours: null, icon: null, theme: null, sortOrder: 0, status: "published", prerequisiteCourseIds: [],
      modules: [{ id: "m", slug: "m", title: "M", summary: null, estimatedMinutes: null, sortOrder: 0, status: "published", prerequisiteModuleIds: [], lessons: [L("read"), L("check", { lessonType: "quiz", completionType: "assessment", title: "Knowledge check" })] }] }] };
  const done = (at: string) => ({ status: "completed", startedAt: at, lastViewedAt: at, completedAt: at });
  const items = recentActivity(path, new Map([["read", done("2026-12-01T10:00:00Z")], ["check", done("2026-12-01T11:00:00Z")]]), {
    assessments: [{ assessmentId: "q", title: "Knowledge check", lessonId: "check", submittedAt: "2026-12-01T11:00:00Z", passed: true },
                  { assessmentId: "other", title: "Other path quiz", lessonId: "elsewhere", submittedAt: "2026-12-01T11:30:00Z", passed: true }],
  });
  assert.deepEqual(items.map((i) => `${i.kind}:${i.title}`), ["module_completed:M", "assessment_passed:Knowledge check", "lesson_completed:read"]);
});
