import type { ProgressStatus } from "@/types/database";
import type {
  CourseOutline,
  CourseState,
  LessonRecord,
  LessonRef,
  LessonState,
  ModuleOutline,
  ModuleState,
  PathOutline,
  PathProgress,
} from "@/types/domain";

/**
 * Central progress & lock calculation for one learner on one path (pure, no I/O).
 *
 * Used by the dashboard, path page, course page and lesson pages, and mirrors the
 * authoritative database rules (course_lesson_ids / is_course_completed /
 * is_course_unlocked / is_module_unlocked). The UI uses it to *show* progress and locks;
 * the database still *enforces* them, so a tampered client can't skip ahead.
 *
 * Rules
 * - Only lessons present in the outline count: the outline already excludes draft and
 *   archived content (and unpublished parents). Optional lessons (isRequired = false) are
 *   shown but never count towards completion.
 * - Lesson progress = completed required lessons / required lessons (rounded, clamped 0–100).
 * - Course completed = it has required lessons and all of them are completed.
 *   A course with no required lessons never blocks the next course.
 * - Course locked = prerequisites enforced, viewer can't bypass, and a prerequisite course
 *   in this path isn't complete. Modules can additionally require other modules.
 * - Path progress = completed required lessons across the path / total required lessons.
 */

type Input = ReadonlyMap<string, LessonRecord | ProgressStatus>;

const clampPercent = (done: number, total: number) =>
  total > 0 ? Math.min(100, Math.max(0, Math.round((done / total) * 100))) : 0;

function toRecord(value: LessonRecord | ProgressStatus | undefined): LessonRecord {
  if (!value) return { status: "not_started", startedAt: null, lastViewedAt: null, completedAt: null };
  if (typeof value === "string") return { status: value, startedAt: null, lastViewedAt: null, completedAt: null };
  return value;
}

/** Sorts by sort_order, then title, then id, so duplicate or missing order values are stable. */
function bySortOrder<T extends { sortOrder: number; title: string; id: string }>(items: readonly T[]): T[] {
  return [...items].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
  );
}

/** Returns a copy of the outline with courses, modules and lessons in curriculum order. */
export function orderOutline(path: PathOutline): PathOutline {
  return {
    ...path,
    courses: bySortOrder(path.courses).map((c) => ({
      ...c,
      modules: bySortOrder(c.modules).map((m) => ({ ...m, lessons: bySortOrder(m.lessons) })),
    })),
  };
}

function ref(course: CourseOutline, mod: ModuleOutline, lesson: { id: string; slug: string; title: string }): LessonRef {
  return {
    lessonId: lesson.id,
    courseId: course.id,
    courseSlug: course.slug,
    courseTitle: course.title,
    moduleSlug: mod.slug,
    moduleTitle: mod.title,
    lessonSlug: lesson.slug,
    title: lesson.title,
  };
}

export function computePathProgress(
  rawPath: PathOutline,
  records: Input,
  options: { enforcePrerequisites: boolean; bypassLocks: boolean },
): PathProgress {
  const path = orderOutline(rawPath);
  const enforce = options.enforcePrerequisites && !options.bypassLocks;
  const recordOf = (lessonId: string) => toRecord(records.get(lessonId));

  // Pass 1: completion (independent of locks). Required lessons only.
  const moduleDone = new Map<string, boolean>();
  const courseDone = new Map<string, boolean>();
  for (const course of path.courses) {
    let allDone = true;
    for (const mod of course.modules) {
      const required = mod.lessons.filter((l) => l.isRequired);
      const done = required.every((l) => recordOf(l.id).status === "completed");
      moduleDone.set(mod.id, done);
      if (!done) allDone = false;
    }
    courseDone.set(course.id, allDone); // vacuously true for a course with no required lessons
  }
  const courseTitle = new Map(path.courses.map((c) => [c.id, c.title]));

  const lessons: Record<string, LessonState> = {};
  const modules: Record<string, ModuleState> = {};
  const courses: Record<string, CourseState> = {};
  const flat: Array<{ ref: LessonRef; lessonId: string; locked: boolean; required: boolean; record: LessonRecord }> = [];

  let pathDone = 0;
  let pathTotal = 0;
  let completedCourses = 0;

  for (const course of path.courses) {
    // Prerequisites outside this (visible) path are ignored, as in the database.
    const blockedBy = enforce
      ? course.prerequisiteCourseIds
          .filter((id) => courseDone.has(id) && !courseDone.get(id))
          .map((id) => courseTitle.get(id) ?? "a previous course")
      : [];
    const courseLocked = blockedBy.length > 0;

    let done = 0;
    let total = 0;
    let anyActivity = false;
    let nextInCourse: LessonRef | null = null;

    for (const mod of course.modules) {
      const moduleLocked =
        courseLocked ||
        (enforce && mod.prerequisiteModuleIds.some((id) => moduleDone.has(id) && !moduleDone.get(id)));

      let modDone = 0;
      let modTotal = 0;
      for (const lesson of mod.lessons) {
        const record = recordOf(lesson.id);
        lessons[lesson.id] = { lessonId: lesson.id, status: record.status, locked: moduleLocked, required: lesson.isRequired };
        if (record.status !== "not_started") anyActivity = true;
        flat.push({ ref: ref(course, mod, lesson), lessonId: lesson.id, locked: moduleLocked, required: lesson.isRequired, record });
        if (!lesson.isRequired) continue;
        modTotal += 1;
        if (record.status === "completed") modDone += 1;
        else if (!moduleLocked && !nextInCourse) nextInCourse = ref(course, mod, lesson);
      }

      modules[mod.id] = {
        moduleId: mod.id,
        completedLessons: modDone,
        totalLessons: modTotal,
        completed: modTotal > 0 && modDone === modTotal,
        locked: moduleLocked,
      };
      done += modDone;
      total += modTotal;
    }

    const completed = total > 0 && done === total;
    if (completed) completedCourses += 1;
    courses[course.id] = {
      courseId: course.id,
      completedLessons: done,
      totalLessons: total,
      percent: clampPercent(done, total),
      status: completed ? "completed" : anyActivity ? "in_progress" : "not_started",
      state: courseLocked ? "locked" : completed ? "completed" : anyActivity ? "in_progress" : "available",
      locked: courseLocked,
      hasContent: total > 0,
      blockedBy,
      nextLesson: completed ? null : nextInCourse,
    };
    pathDone += done;
    pathTotal += total;
  }

  // Continue learning: prefer the most recently viewed lesson that was started but not
  // finished (and is still available); otherwise the first incomplete, unlocked required
  // lesson in curriculum order.
  const candidates = flat.filter((f) => f.required && !f.locked && f.record.status !== "completed");
  const resumable = candidates
    .filter((f) => f.record.status === "in_progress")
    .sort((a, b) => (b.record.lastViewedAt ?? b.record.startedAt ?? "").localeCompare(a.record.lastViewedAt ?? a.record.startedAt ?? ""));
  const pick = resumable[0] ?? candidates[0] ?? null;
  const anyProgress = flat.some((f) => f.record.status !== "not_started");
  const current = pick ? { ...pick.ref, reason: resumable[0] ? ("resume" as const) : anyProgress ? ("next" as const) : ("start" as const) } : null;

  // What comes after the current lesson (next required lesson in order, may be locked).
  let afterCurrent: LessonRef | null = null;
  if (pick) {
    const i = flat.findIndex((f) => f.lessonId === pick.lessonId);
    afterCurrent = flat.slice(i + 1).find((f) => f.required && f.record.status !== "completed")?.ref ?? null;
  }

  const firstUnfinished = path.courses.find((c) => courses[c.id]?.hasContent && courses[c.id]?.state !== "completed");
  const currentCourseId = current?.courseId ?? firstUnfinished?.id ?? null;
  const currentIndex = path.courses.findIndex((c) => c.id === currentCourseId);
  const nextCourse = path.courses
    .slice(currentIndex + 1)
    .find((c) => courses[c.id]?.state !== "completed");

  return {
    percent: clampPercent(pathDone, pathTotal),
    completedLessons: pathDone,
    totalLessons: pathTotal,
    completedCourses,
    totalCourses: path.courses.length,
    isComplete: pathTotal > 0 && pathDone === pathTotal,
    lessons,
    modules,
    courses,
    current,
    currentCourseId,
    afterCurrent,
    nextCourseId: currentIndex >= 0 ? (nextCourse?.id ?? null) : null,
    nextLesson: current
      ? { courseSlug: current.courseSlug, moduleSlug: current.moduleSlug, lessonSlug: current.lessonSlug, title: current.title }
      : null,
  };
}
