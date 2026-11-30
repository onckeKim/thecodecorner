// Unit tests for Phase 3 progress logic: course status, prerequisites, continue learning,
// path completion, activity, weekly summary and dashboard messages. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

const { computePathProgress } = await import("../../src/server/progress/compute.ts");
const { recentActivity, weeklySummary, weekStart, dashboardMessage } = await import("../../src/server/progress/insights.ts");

type Rec = { status: "not_started" | "in_progress" | "completed"; startedAt: string | null; lastViewedAt: string | null; completedAt: string | null };

let order = 0;
const L = (id: string, extra: Record<string, unknown> = {}) => ({ id, slug: id, title: `Lesson ${id}`, summary: null, lessonType: "reading", completionType: "manual", estimatedMinutes: 5, xpReward: 10, sortOrder: order++, status: "published", isRequired: true, ...extra });
const M = (id: string, lessons: ReturnType<typeof L>[], sortOrder = 0) => ({ id, slug: id, title: `Module ${id}`, summary: null, estimatedMinutes: null, sortOrder, status: "published", prerequisiteModuleIds: [] as string[], lessons });
const C = (id: string, title: string, sortOrder: number, modules: ReturnType<typeof M>[], prereq: string[] = []) => ({ id, slug: id, title, summary: null, description: null, level: null, estimatedHours: null, icon: null, theme: null, sortOrder, status: "published", prerequisiteCourseIds: prereq, modules });

// Data Analyst-shaped path: 5 courses chained by prerequisites.
const path = {
  id: "da", slug: "data-analyst", title: "Data Analyst", summary: null, description: null, level: null, estimatedHours: null, icon: null, status: "published",
  courses: [
    C("df", "Data Fundamentals", 1, [M("df1", [L("df-a"), L("df-b")]), M("df2", [L("df-c")], 1)]),
    C("xl", "Excel for Data Analysis", 2, [M("xl1", [L("xl-a"), L("xl-b")])], ["df"]),
    C("sql", "SQL for Data Analysis", 3, [M("sql1", [L("sql-a")])], ["xl"]),
    C("pbi", "Power BI", 4, [M("pbi1", [L("pbi-a")])], ["sql"]),
    C("cap", "Data Analyst Capstone", 5, [M("cap1", [L("cap-a")])], ["pbi"]),
  ],
};
const opts = { enforcePrerequisites: true, bypassLocks: false };
const done = (at = "2026-11-25T10:00:00Z"): Rec => ({ status: "completed", startedAt: at, lastViewedAt: at, completedAt: at });
const started = (at: string): Rec => ({ status: "in_progress", startedAt: at, lastViewedAt: at, completedAt: null });
const recs = (o: Record<string, Rec>) => new Map(Object.entries(o));

test("Scenario 1: new learner", () => {
  const p = computePathProgress(path, new Map(), opts);
  assert.equal(p.percent, 0);
  assert.equal(p.completedCourses, 0);
  assert.equal(p.totalCourses, 5);
  assert.equal(p.courses.df.state, "available");
  for (const id of ["xl", "sql", "pbi", "cap"]) assert.equal(p.courses[id].state, "locked");
  assert.deepEqual(p.courses.xl.blockedBy, ["Data Fundamentals"]);
  assert.equal(p.current?.lessonSlug, "df-a");
  assert.equal(p.current?.reason, "start");
  assert.equal(p.afterCurrent?.lessonSlug, "df-b");
  assert.equal(p.nextCourseId, "xl");
  assert.equal(p.isComplete, false);
});

test("Scenario 2: returning learner part-way through Data Fundamentals", () => {
  const p = computePathProgress(path, recs({ "df-a": done(), "df-b": started("2026-11-26T09:00:00Z") }), opts);
  assert.equal(p.courses.df.state, "in_progress");
  assert.equal(p.courses.df.percent, 33);
  assert.equal(p.percent, 13); // 1 of 8 required lessons (12.5 rounds to 13)
  assert.equal(p.current?.lessonSlug, "df-b");
  assert.equal(p.current?.reason, "resume");
  assert.equal(p.currentCourseId, "df");
});

test("resume prefers the most recently viewed unfinished lesson", () => {
  const p = computePathProgress(path, recs({ "df-a": started("2026-11-20T09:00:00Z"), "df-c": started("2026-11-26T09:00:00Z") }), opts);
  assert.equal(p.current?.lessonSlug, "df-c");
  assert.equal(p.current?.reason, "resume");
});

test("Scenario 3: completing Data Fundamentals unlocks Excel", () => {
  const p = computePathProgress(path, recs({ "df-a": done(), "df-b": done(), "df-c": done() }), opts);
  assert.equal(p.courses.df.state, "completed");
  assert.equal(p.courses.df.percent, 100);
  assert.equal(p.courses.xl.state, "available");
  assert.equal(p.courses.sql.state, "locked");
  assert.deepEqual(p.courses.sql.blockedBy, ["Excel for Data Analysis"]);
  assert.equal(p.completedCourses, 1);
  assert.equal(p.percent, 38); // 3 of 8 required lessons
  assert.equal(p.current?.lessonSlug, "xl-a");
  assert.equal(p.current?.reason, "next");
  assert.equal(p.currentCourseId, "xl");
});

test("Scenario 4: lessons in locked courses are locked and never suggested", () => {
  const p = computePathProgress(path, new Map(), opts);
  assert.equal(p.lessons["xl-a"].locked, true);
  assert.equal(p.courses.xl.nextLesson, null);
  // A stray in-progress record in a locked course must not become the continue target.
  const q = computePathProgress(path, recs({ "sql-a": started("2026-11-26T09:00:00Z") }), opts);
  assert.equal(q.current?.lessonSlug, "df-a");
});

test("Scenario 6: completed path", () => {
  const all = Object.fromEntries(["df-a", "df-b", "df-c", "xl-a", "xl-b", "sql-a", "pbi-a", "cap-a"].map((id) => [id, done()]));
  const p = computePathProgress(path, recs(all), opts);
  assert.equal(p.percent, 100);
  assert.equal(p.isComplete, true);
  assert.equal(p.completedCourses, 5);
  assert.equal(p.current, null);
  assert.equal(p.afterCurrent, null);
  for (const id of ["df", "xl", "sql", "pbi", "cap"]) assert.equal(p.courses[id].state, "completed");
});

test("admins and testing mode bypass locks; normal learners do not", () => {
  assert.equal(computePathProgress(path, new Map(), { enforcePrerequisites: true, bypassLocks: true }).courses.cap.state, "available");
  assert.equal(computePathProgress(path, new Map(), { enforcePrerequisites: false, bypassLocks: false }).courses.cap.state, "available");
});

test("optional lessons and empty courses", () => {
  const p2 = { ...path, courses: [
    C("a", "A", 1, [M("a1", [L("a-1"), L("a-opt", { isRequired: false })])]),
    C("e", "Empty", 2, [M("e1", [])], ["a"]),
    C("b", "B", 3, [M("b1", [L("b-1")])], ["e"]),
  ] };
  const p = computePathProgress(p2, recs({ "a-1": done() }), opts);
  assert.equal(p.courses.a.state, "completed"); // optional lesson ignored
  assert.equal(p.courses.e.hasContent, false);
  assert.equal(p.courses.e.percent, 0);
  assert.equal(p.courses.b.state, "available"); // empty course doesn't block
  assert.equal(p.current?.lessonSlug, "b-1");
  assert.equal(p.totalLessons, 2);
});

test("curriculum order comes from sort_order, not input order", () => {
  const shuffled = { ...path, courses: [...path.courses].reverse() };
  const p = computePathProgress(shuffled, new Map(), opts);
  assert.equal(p.current?.courseSlug, "df");
});

test("percent never leaves 0–100 and handles zero lessons", () => {
  const empty = { ...path, courses: [] };
  const p = computePathProgress(empty, new Map(), opts);
  assert.equal(p.percent, 0);
  assert.equal(p.isComplete, false);
  assert.equal(p.current, null);
});

test("recent activity is derived from real records, newest first", () => {
  const items = recentActivity(path, recs({ "df-a": done("2026-11-24T10:00:00Z"), "df-b": done("2026-11-25T10:00:00Z"), "df-c": started("2026-11-26T08:00:00Z") }), {
    enrolledAt: "2026-11-23T09:00:00Z",
    courseCompletedAt: new Map(),
  });
  assert.deepEqual(items.map((i) => i.kind), ["lesson_started", "module_completed", "lesson_completed", "lesson_completed", "enrolled"]);
  assert.equal(items[1]?.title, "Module df1");
  assert.equal(recentActivity(path, new Map(), {}).length, 0);
});

test("weekly summary counts active days Monday–Sunday in the learner's time zone", () => {
  const now = new Date("2026-11-26T12:00:00Z"); // Thursday
  assert.equal(weekStart(now, "UTC"), "2026-11-23");
  // 23:30 on Sunday 22nd in UTC is already Monday 23rd in Tokyo
  assert.equal(weekStart(new Date("2026-11-22T23:30:00Z"), "Asia/Tokyo"), "2026-11-23");
  const w = weeklySummary([done("2026-11-24T10:00:00Z"), started("2026-11-26T08:00:00Z"), done("2026-11-20T10:00:00Z")], { now, timeZone: "UTC", targetDays: 3 });
  assert.equal(w.activeDays, 2);
  assert.equal(w.lessonsCompleted, 1);
  assert.equal(w.met, false);
  assert.equal(w.percent, 67);
  assert.equal(weeklySummary([], { now, timeZone: "Not/AZone", targetDays: null }).percent, 0);
});

test("dashboard messages are deterministic", () => {
  const weekly = { weekStart: "", activeDays: 0, lessonsCompleted: 0, targetDays: 3, met: false, percent: 0 };
  assert.match(dashboardMessage(computePathProgress(path, new Map(), opts), weekly, path), /Start your Data Analyst/);
  assert.match(dashboardMessage(computePathProgress(path, recs({ "df-a": done(), "df-b": started("2026-11-26T09:00:00Z") }), opts), weekly, path), /Continue where you left off/);
  assert.match(dashboardMessage(computePathProgress(path, recs({ "df-a": done() }), opts), weekly, path), /progress towards completing Data Fundamentals/);
  assert.match(dashboardMessage(computePathProgress(path, recs({ "df-a": done() }), opts), { ...weekly, met: true }, path), /weekly learning target/);
});
