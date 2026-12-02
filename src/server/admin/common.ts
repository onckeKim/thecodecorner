/**
 * Shared admin definitions (safe to import from client components: no server code here).
 */
export const REORDER_TABLES = [
  "learning_paths", "courses", "modules", "lessons", "assessment_questions", "assessment_question_options", "exercises", "exercise_hints",
  "project_requirements", "project_rubric_criteria", "project_deliverables", "project_critical_requirements", "lesson_resources", "achievements",
] as const;
export type ReorderTable = (typeof REORDER_TABLES)[number];

/** Curriculum entities with a draft/published/archived status, their table and admin route. */
export const STATUS_ENTITIES = {
  path: { table: "learning_paths", label: "learning path", route: "/admin/paths" },
  course: { table: "courses", label: "course", route: "/admin/courses" },
  module: { table: "modules", label: "module", route: "/admin/modules" },
  lesson: { table: "lessons", label: "lesson", route: "/admin/lessons" },
  assessment: { table: "assessments", label: "assessment", route: "/admin/assessments" },
  exercise: { table: "exercises", label: "SQL challenge", route: "/admin/sql-challenges" },
  project: { table: "projects", label: "project", route: "/admin/projects" },
  achievement: { table: "achievements", label: "achievement", route: "/admin/achievements" },
} as const;
export type StatusEntity = keyof typeof STATUS_ENTITIES;

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** "Revenue by Branch!" → "revenue-by-branch". */
export function slugify(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

export const STATUS_OPTIONS = [
  { value: "draft", label: "Draft" },
  { value: "published", label: "Published" },
  { value: "archived", label: "Archived" },
];

export const LESSON_TYPES = ["reading", "video", "exercise", "quiz", "project", "practical", "resource", "mixed"] as const;
export const COMPLETION_TYPES = ["manual", "assessment", "challenge", "project"] as const;
export const COMPLETION_LABELS: Record<(typeof COMPLETION_TYPES)[number], string> = {
  manual: "Learner marks it complete (reading lesson)",
  assessment: "Passing its assessment",
  challenge: "Passing its required SQL challenges",
  project: "Passing its project review",
};
export const LEVEL_OPTIONS = [
  { value: "beginner", label: "Beginner" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
];
