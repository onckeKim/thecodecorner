// Unit tests for the Phase 4 lesson engine: hierarchical slug resolution, ordering,
// previous/next across modules and courses, content block validation and URL safety,
// video allowlisting, and course progress with optional lessons. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

const { locateLesson, flattenPath, courseAfter, firstLessonOf } = await import("../../src/lib/curriculum/navigation.ts");
const { parseContent, videoEmbed } = await import("../../src/lib/content/blocks.ts");
const { computePathProgress } = await import("../../src/server/progress/compute.ts");

const L = (id: string, sortOrder: number, extra: Record<string, unknown> = {}) => ({ id, slug: id, title: `Lesson ${id}`, summary: null, lessonType: "reading", completionType: "manual", estimatedMinutes: 5, xpReward: 0, sortOrder, status: "published", isRequired: true, ...extra });
const M = (id: string, sortOrder: number, lessons: ReturnType<typeof L>[]) => ({ id, slug: id, title: `Module ${id}`, summary: null, estimatedMinutes: null, sortOrder, status: "published", prerequisiteModuleIds: [] as string[], lessons });
const C = (id: string, sortOrder: number, modules: ReturnType<typeof M>[], prereq: string[] = []) => ({ id, slug: id, title: `Course ${id}`, summary: null, description: null, level: null, estimatedHours: null, icon: null, theme: null, sortOrder, status: "published", prerequisiteCourseIds: prereq, modules });

// A generic (non Data Analyst) path: the engine must not depend on any specific path.
const path = {
  id: "web", slug: "web-dev", title: "Web Developer", summary: null, description: null, level: null, estimatedHours: null, icon: null, status: "published",
  courses: [
    C("html", 1, [M("basics", 1, [L("a", 1), L("b", 2)]), M("forms", 2, [L("c", 1), L("glossary", 2, { isRequired: false })])]),
    C("css", 2, [M("selectors", 1, [L("d", 1)])], ["html"]),
  ],
};

test("resolves a lesson only through its full hierarchy", () => {
  assert.equal(locateLesson(path, "html", "basics", "a")?.lesson.id, "a");
  assert.equal(locateLesson(path, "html", "forms", "a"), null, "lesson under the wrong module");
  assert.equal(locateLesson(path, "css", "basics", "a"), null, "module under the wrong course");
  assert.equal(locateLesson(path, "html", "basics", "missing"), null);
});

test("walks lessons in curriculum order", () => {
  assert.deepEqual(flattenPath(path).map((f) => f.lesson.id), ["a", "b", "c", "glossary", "d"]);
});

test("previous/next cross module and course boundaries", () => {
  const b = locateLesson(path, "html", "basics", "b")!;
  assert.equal(b.next?.lessonId, "c", "next crosses into the next module");
  assert.equal(b.next?.sameCourse, true);
  const c = locateLesson(path, "html", "forms", "c")!;
  assert.equal(c.previous?.lessonId, "b", "previous crosses back to the previous module");
  const g = locateLesson(path, "html", "forms", "glossary")!;
  assert.equal(g.next?.lessonId, "d");
  assert.equal(g.next?.sameCourse, false, "next crosses into the next course");
  assert.equal(g.next?.href, "/learn/web-dev/css/selectors/d");
  assert.equal(locateLesson(path, "html", "basics", "a")!.previous, null, "first lesson has no previous");
  const d = locateLesson(path, "css", "selectors", "d")!;
  assert.equal(d.next, null, "last lesson of the path has no next");
  assert.equal(d.lastInPath, true);
});

test("reports the lesson's position in its course and module", () => {
  const c = locateLesson(path, "html", "forms", "c")!;
  assert.deepEqual([c.courseIndex, c.courseTotal, c.moduleIndex, c.moduleTotal], [3, 4, 1, 2]);
  assert.equal(c.lastInCourse, false);
  assert.equal(locateLesson(path, "html", "forms", "glossary")!.lastInCourse, true);
});

test("finds the next course and a course's first lesson", () => {
  assert.equal(courseAfter(path, "html")?.id, "css");
  assert.equal(courseAfter(path, "css"), null);
  assert.equal(firstLessonOf(path, path.courses[1]!)?.href, "/learn/web-dev/css/selectors/d");
});

test("optional lessons don't block course completion; completion unlocks the next course", () => {
  const rec = (status: string) => ({ status, startedAt: "2026-11-30T10:00:00Z", lastViewedAt: null, completedAt: status === "completed" ? "2026-11-30T10:05:00Z" : null });
  const partial = computePathProgress(path, new Map([["a", rec("completed")], ["b", rec("completed")]]), { enforcePrerequisites: true, bypassLocks: false });
  assert.equal(partial.courses.html.percent, 67);
  assert.equal(partial.modules.basics.completed, true, "module complete when its required lessons are");
  assert.equal(partial.lessons.d.locked, true, "next course locked until this one is complete");
  const done = computePathProgress(path, new Map([["a", rec("completed")], ["b", rec("completed")], ["c", rec("completed")]]), { enforcePrerequisites: true, bypassLocks: false });
  assert.equal(done.courses.html.state, "completed", "optional glossary not needed");
  assert.equal(done.lessons.d.locked, false, "completing the course unlocks the next one");
  assert.equal(done.current?.lessonId, "d");
});

test("validates every content block type", () => {
  const { blocks, invalidCount } = parseContent([
    { type: "heading", text: "Intro" },
    { type: "paragraph", text: "Some **bold** text" },
    { type: "list", style: "number", items: ["one", "two"] },
    { type: "callout", variant: "hint", text: "Tip" },
    { type: "example", title: "Worked example", text: "Explained", code: { language: "sql", code: "select 1;" } },
    { type: "image", src: "https://example.com/chart.png", alt: "A bar chart" },
    { type: "video", title: "Intro video", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
    { type: "link", url: "https://www.postgresql.org/docs/", title: "Docs" },
    { type: "resources" },
    { type: "code", language: "sql", code: "select * from orders;" },
  ]);
  assert.equal(invalidCount, 0);
  assert.equal(blocks.length, 10);
});

test("rejects unsafe or malformed blocks without hiding the rest", () => {
  const { blocks, invalidCount } = parseContent([
    { type: "link", url: "javascript:alert(1)", title: "x" },
    { type: "link", url: "http://insecure.example.com", title: "x" },
    { type: "image", src: "data:image/png;base64,AAAA", alt: "x" },
    { type: "image", src: "https://example.com/a.png", alt: "" },
    { type: "video", title: "v", url: "javascript:alert(1)" },
    { type: "html", html: "<script>alert(1)</script>" },
    { type: "example", title: "Empty example" },
    { type: "paragraph", text: "<img src=x onerror=alert(1)>" },
  ]);
  assert.equal(invalidCount, 7);
  assert.equal(blocks.length, 1, "HTML-looking text is kept as text (rendered escaped, never as HTML)");
});

test("only allowlisted video providers are embedded", () => {
  assert.equal(videoEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ")?.src, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.equal(videoEmbed("https://youtu.be/dQw4w9WgXcQ")?.provider, "youtube");
  assert.equal(videoEmbed("https://vimeo.com/123456789")?.src, "https://player.vimeo.com/video/123456789?dnt=1");
  assert.equal(videoEmbed("https://evil.example.com/embed/dQw4w9WgXcQ"), null);
  assert.equal(videoEmbed("https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ"), null);
  assert.equal(videoEmbed("https://www.youtube.com/watch?v=bad\"id"), null);
  assert.equal(videoEmbed("http://www.youtube.com/watch?v=dQw4w9WgXcQ"), null);
});
