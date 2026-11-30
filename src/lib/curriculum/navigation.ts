import { routes } from "../routes.ts";
import type { CourseOutline, LessonLink, LessonOutline, ModuleOutline, PathOutline } from "@/types/domain";

/**
 * Pure curriculum navigation (no database, no path-specific rules).
 *
 * Works on any ordered PathOutline: lessons are walked in curriculum order
 * (course → module → lesson), so previous/next cross module and course boundaries.
 */

export type FlatLesson = { course: CourseOutline; module: ModuleOutline; lesson: LessonOutline };

export function flattenPath(path: PathOutline): FlatLesson[] {
  const flat: FlatLesson[] = [];
  for (const course of path.courses)
    for (const mod of course.modules) for (const lesson of mod.lessons) flat.push({ course, module: mod, lesson });
  return flat;
}

export type LessonNeighbour = LessonLink & { lessonId: string; courseId: string; sameCourse: boolean };

export type LessonPosition = {
  path: PathOutline;
  course: CourseOutline;
  module: ModuleOutline;
  lesson: LessonOutline;
  previous: LessonNeighbour | null;
  next: LessonNeighbour | null;
  /** 1-based position of the lesson within its course and module. */
  courseIndex: number;
  courseTotal: number;
  moduleIndex: number;
  moduleTotal: number;
  /** True when this is the last lesson of its course / of the whole path. */
  lastInCourse: boolean;
  lastInPath: boolean;
};

/**
 * Resolves /course/module/lesson slugs inside a path. Every level must match and belong to
 * its parent (a lesson slug under the wrong module returns null), so mismatched URLs 404.
 */
export function locateLesson(path: PathOutline, courseSlug: string, moduleSlug: string, lessonSlug: string): LessonPosition | null {
  const flat = flattenPath(path);
  const index = flat.findIndex((f) => f.course.slug === courseSlug && f.module.slug === moduleSlug && f.lesson.slug === lessonSlug);
  const here = flat[index];
  if (index === -1 || !here) return null;

  const neighbour = (f: FlatLesson | undefined): LessonNeighbour | null =>
    f
      ? {
          title: f.lesson.title,
          href: routes.lesson(path.slug, f.course.slug, f.module.slug, f.lesson.slug),
          lessonId: f.lesson.id,
          courseId: f.course.id,
          sameCourse: f.course.id === here.course.id,
        }
      : null;

  const inCourse = flat.filter((f) => f.course.id === here.course.id);
  const courseIndex = inCourse.findIndex((f) => f.lesson.id === here.lesson.id) + 1;
  const moduleIndex = here.module.lessons.findIndex((l) => l.id === here.lesson.id) + 1;

  return {
    path,
    course: here.course,
    module: here.module,
    lesson: here.lesson,
    previous: neighbour(flat[index - 1]),
    next: neighbour(flat[index + 1]),
    courseIndex,
    courseTotal: inCourse.length,
    moduleIndex,
    moduleTotal: here.module.lessons.length,
    lastInCourse: courseIndex === inCourse.length,
    lastInPath: index === flat.length - 1,
  };
}

/** The course after `courseId` in path order (null for the last course). */
export function courseAfter(path: PathOutline, courseId: string): CourseOutline | null {
  const i = path.courses.findIndex((c) => c.id === courseId);
  return i === -1 ? null : (path.courses[i + 1] ?? null);
}

/** First lesson of a course in curriculum order (used for "Review" links). */
export function firstLessonOf(path: PathOutline, course: CourseOutline): LessonLink | null {
  for (const mod of course.modules) {
    const lesson = mod.lessons[0];
    if (lesson) return { title: lesson.title, href: routes.lesson(path.slug, course.slug, mod.slug, lesson.slug) };
  }
  return null;
}
