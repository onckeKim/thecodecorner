import type {
  CompletionType,
  ContentStatus,
  DifficultyLevel,
  EnrolmentStatus,
  LessonType,
  ProgressStatus,
  ResourceFormat,
  TopicTheme,
} from "./database";

/** Platform roles. Stored in public.roles / public.user_roles. */
export type RoleId = "learner" | "admin" | "reviewer";

/** The signed-in user as seen by the application. */
export type Viewer = {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  displayName: string;
  username: string | null;
  roles: RoleId[];
  isAdmin: boolean;
  /** Admins and reviewers can review project submissions. */
  canReview: boolean;
  onboardingCompleted: boolean;
};

// ---------------------------------------------------------------------------
// Curriculum
// ---------------------------------------------------------------------------
export type PathSummary = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  level: DifficultyLevel | null;
  estimatedHours: number | null;
  icon: string | null;
  courseCount: number;
};

export type LessonOutline = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  lessonType: LessonType;
  /** How the lesson is completed: manual ("Mark as complete") or by passing its assessment. */
  completionType: CompletionType;
  estimatedMinutes: number | null;
  xpReward: number;
  sortOrder: number;
  status: ContentStatus;
  /** Optional lessons are shown but don't count towards completion. */
  isRequired: boolean;
};

export type ModuleOutline = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  estimatedMinutes: number | null;
  sortOrder: number;
  status: ContentStatus;
  prerequisiteModuleIds: string[];
  lessons: LessonOutline[];
};

export type CourseOutline = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  description: string | null;
  level: DifficultyLevel | null;
  estimatedHours: number | null;
  icon: string | null;
  theme: TopicTheme | null;
  sortOrder: number;
  status: ContentStatus;
  prerequisiteCourseIds: string[];
  modules: ModuleOutline[];
};

export type PathOutline = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  description: string | null;
  level: DifficultyLevel | null;
  estimatedHours: number | null;
  icon: string | null;
  status: ContentStatus;
  courses: CourseOutline[];
};

export type LessonDetail = LessonOutline & {
  content: unknown;
  videoUrl: string | null;
};

/** A downloadable file or external link attached to a lesson. */
export type LessonResource = {
  id: string;
  title: string;
  description: string | null;
  kind: "file" | "link";
  format: ResourceFormat;
  /** Only for links (https). Files are downloaded through the access-checked /downloads route. */
  externalUrl: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
};

export type LessonLink = {
  title: string;
  href: string;
};

// ---------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------
export type Enrolment = {
  id: string;
  pathId: string;
  status: EnrolmentStatus;
  enrolledAt: string;
  completedAt: string | null;
};

export type LessonState = {
  lessonId: string;
  status: ProgressStatus;
  locked: boolean;
  required: boolean;
};

export type ModuleState = {
  moduleId: string;
  completedLessons: number;
  totalLessons: number;
  completed: boolean;
  locked: boolean;
};

/** Learner-facing course status (single source: computePathProgress). */
export type CourseStatus = "locked" | "available" | "in_progress" | "completed";

/** A lesson located in its path, enough to build a link and a label. */
export type LessonRef = {
  lessonId: string;
  courseId: string;
  courseSlug: string;
  courseTitle: string;
  moduleSlug: string;
  moduleTitle: string;
  lessonSlug: string;
  title: string;
};

export type CourseState = {
  courseId: string;
  completedLessons: number;
  totalLessons: number;
  percent: number;
  /** Raw progress status (not_started / in_progress / completed). */
  status: ProgressStatus;
  /** Learner-facing status: locked / available / in_progress / completed. */
  state: CourseStatus;
  locked: boolean;
  /** False when the course has no required published lessons yet. */
  hasContent: boolean;
  /** Titles of incomplete prerequisite courses (for "complete X first" messages). */
  blockedBy: string[];
  /** First incomplete, unlocked required lesson in this course (curriculum order). */
  nextLesson: LessonRef | null;
};

export type PathProgress = {
  percent: number;
  completedLessons: number;
  totalLessons: number;
  completedCourses: number;
  totalCourses: number;
  /** Every required lesson in the path is complete. */
  isComplete: boolean;
  lessons: Record<string, LessonState>;
  modules: Record<string, ModuleState>;
  courses: Record<string, CourseState>;
  /** The lesson the learner should continue with (null when complete or nothing is unlocked). */
  current: (LessonRef & { reason: "resume" | "start" | "next" }) | null;
  /** The course containing `current` (or the first unfinished course). */
  currentCourseId: string | null;
  /** The required lesson after `current`, for "up next". */
  afterCurrent: LessonRef | null;
  /** First course after the current one that isn't complete (often locked). */
  nextCourseId: string | null;
  /** @deprecated use `current` (kept for existing callers). */
  nextLesson: { courseSlug: string; moduleSlug: string; lessonSlug: string; title: string } | null;
};

/** Per-lesson learner record used by the progress calculations. */
export type LessonRecord = {
  status: ProgressStatus;
  startedAt: string | null;
  lastViewedAt: string | null;
  completedAt: string | null;
};

export type LearningSummary = {
  totalXp: number;
  lessonsCompleted: number;
  coursesCompleted: number;
  currentStreak: number;
  longestStreak: number;
  achievementsEarned: number;
};

/** Result of complete_lesson(). Module/course/path completion is derived in the database. */
export type CompleteLessonResult = {
  alreadyCompleted: boolean;
  moduleCompleted: boolean;
  courseCompleted: boolean;
  coursePercent: number;
  pathCompleted: boolean;
};

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------
export type FormState<Field extends string = string> = {
  status: "idle" | "success" | "error";
  message?: string;
  fieldErrors?: Partial<Record<Field, string>>;
  /** Optional recovery action shown with the message (e.g. "Sign in again"). */
  link?: { href: string; label: string };
  /** Non-sensitive submitted values, used to refill the form after an error (never passwords). */
  values?: Partial<Record<Field, string>>;
};

export const initialFormState: FormState = { status: "idle" };
