import type { LessonRecord, PathOutline, PathProgress } from "@/types/domain";

/*
 * Pure helpers for the dashboard: recent activity, the weekly activity summary and the
 * contextual greeting. Everything is derived from existing progress records; nothing is
 * invented. Unit-tested in tests/unit/dashboard.test.mts.
 */

// ---------------------------------------------------------------------------
// Recent activity
// ---------------------------------------------------------------------------
export type ActivityKind =
  | "enrolled"
  | "lesson_started"
  | "lesson_completed"
  | "module_completed"
  | "course_completed"
  | "assessment_passed"
  | "assessment_attempted"
  | "challenge_passed"
  | "path_completed"
  | "project_started"
  | "project_submitted"
  | "project_changes_requested"
  | "project_passed"
  | "project_not_passed";

export type ActivityItem = {
  id: string;
  kind: ActivityKind;
  title: string;
  /** ISO timestamp */
  at: string;
  /** Optional link target (lesson, course or path), built by the caller. */
  target?: { courseSlug?: string; moduleSlug?: string; lessonSlug?: string };
};

export const ACTIVITY_LABELS: Record<ActivityKind, string> = {
  enrolled: "Enrolled in",
  lesson_started: "Started",
  lesson_completed: "Completed",
  module_completed: "Finished module",
  course_completed: "Completed course",
  assessment_passed: "Passed",
  assessment_attempted: "Attempted",
  challenge_passed: "Solved SQL challenge",
  path_completed: "Completed the path",
  project_started: "Started project",
  project_submitted: "Submitted project",
  project_changes_requested: "Changes requested on",
  project_passed: "Passed project",
  project_not_passed: "Project not passed:",
};

/** A project submission event: submitted, or its review outcome (one item per submission). */
export type ProjectEvent = {
  submissionId: string;
  title: string;
  lessonId: string | null;
  status: "started" | "submitted" | "under_review" | "changes_requested" | "passed" | "not_passed";
  at: string;
};

/** First passing attempt of a SQL challenge. */
export type ChallengeEvent = { exerciseId: string; title: string; lessonId: string | null; passedAt: string };

/** Latest submitted attempt of an assessment (one per assessment). */
export type AssessmentEvent = { assessmentId: string; title: string; lessonId: string | null; submittedAt: string; passed: boolean };

/**
 * Builds the learner's recent activity from lesson/course progress and the enrolment.
 * Designed so quiz, project and achievement events can be merged in later (same shape).
 */
export function recentActivity(
  path: PathOutline,
  records: ReadonlyMap<string, LessonRecord>,
  options: {
    enrolledAt?: string | null;
    /** Set when the learner has completed every required part of the path. */
    pathCompletedAt?: string | null;
    courseCompletedAt?: ReadonlyMap<string, string | null>;
    assessments?: readonly AssessmentEvent[];
    challenges?: readonly ChallengeEvent[];
    projects?: readonly ProjectEvent[];
    limit?: number;
  },
): ActivityItem[] {
  const items: ActivityItem[] = [];
  const assessmentLessons = new Set((options.assessments ?? []).map((a) => a.lessonId).filter(Boolean));
  const passedProjectLessons = new Set((options.projects ?? []).filter((p) => p.status === "passed").map((p) => p.lessonId).filter(Boolean));
  if (options.enrolledAt) items.push({ id: `enrolled:${path.id}`, kind: "enrolled", title: path.title, at: options.enrolledAt });
  if (options.pathCompletedAt) items.push({ id: `path-done:${path.id}`, kind: "path_completed", title: path.title, at: options.pathCompletedAt });

  for (const course of path.courses) {
    const courseDoneAt = options.courseCompletedAt?.get(course.id);
    if (courseDoneAt) items.push({ id: `course:${course.id}`, kind: "course_completed", title: course.title, at: courseDoneAt, target: { courseSlug: course.slug } });

    for (const mod of course.modules) {
      const required = mod.lessons.filter((l) => l.isRequired);
      const completedTimes = required.map((l) => records.get(l.id)).map((r) => (r?.status === "completed" ? r.completedAt : null));
      // A module counts as finished when it has required lessons and all are completed;
      // only report it for multi-lesson modules (otherwise it duplicates the lesson event).
      if (required.length > 1 && completedTimes.every(Boolean)) {
        const at = completedTimes.filter((t): t is string => !!t).sort().at(-1)!;
        items.push({ id: `module:${mod.id}`, kind: "module_completed", title: mod.title, at, target: { courseSlug: course.slug, moduleSlug: mod.slug } });
      }

      for (const lesson of mod.lessons) {
        const r = records.get(lesson.id);
        if (!r) continue;
        const target = { courseSlug: course.slug, moduleSlug: mod.slug, lessonSlug: lesson.slug };
        // Lessons completed by an assessment are reported by the assessment event instead.
        if (r.status === "completed" && r.completedAt && lesson.completionType === "assessment" && assessmentLessons.has(lesson.id)) {
          continue;
        } else if (r.status === "completed" && lesson.completionType === "project" && passedProjectLessons.has(lesson.id)) {
          continue; // reported by the project_passed event
        } else if (r.status === "completed" && r.completedAt) {
          items.push({ id: `lesson-done:${lesson.id}`, kind: "lesson_completed", title: lesson.title, at: r.completedAt, target });
        } else if (r.startedAt) {
          items.push({ id: `lesson-start:${lesson.id}`, kind: "lesson_started", title: lesson.title, at: r.startedAt, target });
        }
      }
    }
  }

  const lessonTargets = new Map<string, ActivityItem["target"]>();
  for (const course of path.courses)
    for (const mod of course.modules)
      for (const lesson of mod.lessons) lessonTargets.set(lesson.id, { courseSlug: course.slug, moduleSlug: mod.slug, lessonSlug: lesson.slug });
  for (const a of options.assessments ?? []) {
    // Only assessments in this path (their lesson is in the outline).
    const target = a.lessonId ? lessonTargets.get(a.lessonId) : undefined;
    if (!target) continue;
    items.push({ id: `assessment:${a.assessmentId}`, kind: a.passed ? "assessment_passed" : "assessment_attempted", title: a.title, at: a.submittedAt, target });
  }

  for (const c of options.challenges ?? []) {
    const target = c.lessonId ? lessonTargets.get(c.lessonId) : undefined;
    if (!target) continue;
    items.push({ id: `challenge:${c.exerciseId}`, kind: "challenge_passed", title: c.title, at: c.passedAt, target });
  }

  const PROJECT_KIND = { started: "project_started", submitted: "project_submitted", under_review: "project_submitted", changes_requested: "project_changes_requested", passed: "project_passed", not_passed: "project_not_passed" } as const;
  for (const p of options.projects ?? []) {
    const target = p.lessonId ? lessonTargets.get(p.lessonId) : undefined;
    if (!target) continue;
    items.push({ id: `project:${p.submissionId}`, kind: PROJECT_KIND[p.status], title: p.title, at: p.at, target });
  }

  const order: Record<ActivityKind, number> = {
    path_completed: -1, course_completed: 0, module_completed: 1, project_passed: 2, assessment_passed: 3, lesson_completed: 4, challenge_passed: 5, project_changes_requested: 6,
    project_not_passed: 7, project_submitted: 8, assessment_attempted: 9, project_started: 10, lesson_started: 11, enrolled: 12,
  };
  return items
    .sort((a, b) => b.at.localeCompare(a.at) || order[a.kind] - order[b.kind])
    .slice(0, options.limit ?? 5);
}

// ---------------------------------------------------------------------------
// Weekly activity summary
// ---------------------------------------------------------------------------
/** YYYY-MM-DD of an instant in a time zone (falls back to UTC for invalid zones). */
export function localDate(instant: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
  } catch {
    return instant.toISOString().slice(0, 10);
  }
}

/** Monday (YYYY-MM-DD) of the week containing `now`, in the learner's time zone. */
export function weekStart(now: Date, timeZone: string): string {
  const today = localDate(now, timeZone);
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const utcMidday = new Date(Date.UTC(y, m - 1, d, 12));
  const dow = (utcMidday.getUTCDay() + 6) % 7; // Monday = 0
  utcMidday.setUTCDate(utcMidday.getUTCDate() - dow);
  return utcMidday.toISOString().slice(0, 10);
}

export type WeeklyActivityCounts = { lessons: number; quizzes: number; challenges: number; projects: number };

export type WeeklySummary = {
  weekStart: string;
  /**
   * Distinct days this week with learning activity. With reward data (Phase 9) only qualifying
   * completions count (a completed lesson, passed quiz, passed SQL challenge or passed project);
   * without it, any started, viewed or completed lesson counts.
   */
  activeDays: number;
  lessonsCompleted: number;
  targetDays: number | null;
  met: boolean;
  /** 0–100 progress towards the active-day target. */
  percent: number;
  /** Recorded qualifying activity this week (present when reward data is available). */
  activity?: WeeklyActivityCounts;
};

/**
 * Activity-based weekly summary. We don't track study time, so the target is measured in
 * active learning days (Monday–Sunday, learner time zone), never in hours.
 * Known limitation: lesson_progress keeps only the *latest* view per lesson, so a revisit
 * of the same lesson on an earlier day this week may not be counted separately.
 */
export function weeklySummary(
  records: Iterable<LessonRecord>,
  options: {
    now: Date;
    timeZone: string;
    targetDays: number | null;
    /** Qualifying activity days (YYYY-MM-DD, in timeZone) and counts from the reward engine. */
    qualifying?: { days: string[]; activity: WeeklyActivityCounts };
  },
): WeeklySummary {
  const start = weekStart(options.now, options.timeZone);
  const today = localDate(options.now, options.timeZone);
  const days = new Set<string>();
  let lessonsCompleted = 0;
  const inWeek = (iso: string | null) => {
    if (!iso) return null;
    const day = localDate(new Date(iso), options.timeZone);
    return day >= start && day <= today ? day : null;
  };
  for (const r of records) {
    for (const t of [r.startedAt, r.lastViewedAt, r.completedAt]) {
      const day = inWeek(t);
      if (day) days.add(day);
    }
    if (r.status === "completed" && inWeek(r.completedAt)) lessonsCompleted += 1;
  }
  if (options.qualifying) {
    days.clear();
    for (const d of options.qualifying.days) if (d >= start && d <= today) days.add(d);
  }
  const target = options.targetDays && options.targetDays > 0 ? options.targetDays : null;
  return {
    weekStart: start,
    activeDays: days.size,
    lessonsCompleted,
    targetDays: target,
    met: target !== null && days.size >= target,
    percent: target ? Math.min(100, Math.round((days.size / target) * 100)) : 0,
    ...(options.qualifying ? { activity: options.qualifying.activity } : {}),
  };
}

// ---------------------------------------------------------------------------
// Contextual message (deterministic)
// ---------------------------------------------------------------------------
export function dashboardMessage(progress: PathProgress, weekly: WeeklySummary, path: PathOutline): string {
  if (progress.isComplete) return `You’ve completed every course in the ${path.title} path.`;
  if (progress.completedLessons === 0 && progress.current?.reason !== "resume") return `Start your ${path.title} learning journey.`;
  if (weekly.met) return "You’ve reached your weekly learning target. Great work!";
  if (progress.current?.reason === "resume") return "Continue where you left off.";
  const course = progress.currentCourseId ? progress.courses[progress.currentCourseId] : undefined;
  const courseTitle = path.courses.find((c) => c.id === progress.currentCourseId)?.title;
  if (course && courseTitle && course.state === "in_progress") return `You’re making progress towards completing ${courseTitle}.`;
  if (progress.current) return "Your next lesson is ready.";
  return "Your next course unlocks when you complete the one before it.";
}
