/**
 * Database types for the Supabase client.
 *
 * Mirrors supabase/migrations/20261126120000_platform_foundation.sql in the same
 * shape as `supabase gen types typescript`. Once the project is linked, these can be
 * regenerated with:
 *   npx supabase gen types typescript --linked --schema public > src/types/database.ts
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type ContentStatus = "draft" | "published" | "archived";
export type DifficultyLevel = "beginner" | "intermediate" | "advanced";
/** Content-driven types (reading..mixed) are rendered by the lesson engine; exercise/quiz/project are reserved for later engines. */
export type LessonType = "reading" | "video" | "practical" | "resource" | "mixed" | "exercise" | "quiz" | "project";
/** How a lesson is completed. Phase 4 only supports "manual". */
export type CompletionType = "manual" | "assessment" | "challenge" | "project";
export type ResourceFormat = "pdf" | "spreadsheet" | "csv" | "dataset" | "document" | "image" | "link" | "other";
export type ProgressStatus = "not_started" | "in_progress" | "completed";
export type EnrolmentStatus = "active" | "completed" | "withdrawn";
export type QuestionType = "single_choice" | "multiple_choice" | "true_false" | "short_answer";
export type ExerciseType = "sql" | "excel" | "dax" | "power_bi" | "python" | "general";
export type SubmissionStatus = "draft" | "submitted" | "under_review" | "changes_requested" | "passed" | "not_passed" | "withdrawn";
export type ProjectType = "excel" | "power_bi" | "sql" | "python" | "data_engineering" | "web_development" | "cybersecurity" | "cloud" | "ai";
export type XpSource = "lesson" | "quiz" | "exercise" | "project" | "achievement" | "streak" | "admin_adjustment" | "module" | "course" | "path";
export type RewardEventType = "lesson_completed" | "quiz_passed" | "sql_challenge_passed" | "module_completed" | "course_completed" | "project_passed" | "capstone_passed" | "path_completed";
export type AchievementCategory = "Learning" | "Assessments" | "SQL" | "Projects" | "Consistency" | "Milestones";
export type CertificateStatus = "active" | "revoked" | "superseded";
export type RewardNotificationKind = "xp" | "achievement" | "level_up" | "certificate" | "course_completed" | "path_completed";
export type TopicTheme = "sql" | "powerbi" | "excel" | "dax" | "model";

type Timestamps = { created_at: string; updated_at: string };
type Publishable = { status: ContentStatus; published_at: string | null; sort_order: number };

/** Builds a table definition. Insert omits defaulted/generated columns via `Optional`. */
type TableDef<Row, Required extends keyof Row, Optional extends keyof Row = Exclude<keyof Row, Required>> = {
  Row: Row;
  Insert: Pick<Row, Required> & Partial<Pick<Row, Optional>>;
  Update: Partial<Row>;
  Relationships: [];
};

export type RoleRow = { id: string; name: string; description: string | null; created_at: string };

export type ProfileRow = Timestamps & {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  username: string | null;
  display_name: string;
  onboarding_completed: boolean;
  onboarding_completed_at: string | null;
  avatar_url: string | null;
  bio: string | null;
  timezone: string;
};

export type UserRoleRow = { user_id: string; role_id: string; granted_at: string; granted_by: string | null };

export type PlatformSettingRow = {
  key: string;
  value: Json;
  description: string | null;
  updated_at: string;
  updated_by: string | null;
};

export type LearningPathRow = Timestamps &
  Publishable & {
    id: string;
    slug: string;
    title: string;
    summary: string | null;
    description: string | null;
    level: DifficultyLevel | null;
    estimated_hours: number | null;
    icon: string | null;
    created_by: string | null;
    certificate_code: string | null;
  };

export type CourseRow = Timestamps &
  Publishable & {
    id: string;
    path_id: string;
    slug: string;
    title: string;
    summary: string | null;
    description: string | null;
    level: DifficultyLevel | null;
    estimated_hours: number | null;
    icon: string | null;
    theme: TopicTheme | null;
    created_by: string | null;
  };

export type CoursePrerequisiteRow = { course_id: string; required_course_id: string; created_at: string };
export type ModulePrerequisiteRow = { module_id: string; required_module_id: string; created_at: string };

export type ModuleRow = Timestamps &
  Publishable & {
    id: string;
    course_id: string;
    slug: string;
    title: string;
    summary: string | null;
    estimated_minutes: number | null;
    created_by: string | null;
  };

export type LessonRow = Timestamps &
  Publishable & {
    id: string;
    module_id: string;
    slug: string;
    title: string;
    summary: string | null;
    lesson_type: LessonType;
    content: Json;
    video_url: string | null;
    estimated_minutes: number | null;
    xp_reward: number;
    is_required: boolean;
    completion_type: CompletionType;
    created_by: string | null;
  };

export type LessonResourceRow = Timestamps & {
  id: string;
  lesson_id: string;
  title: string;
  description: string | null;
  resource_type: "file" | "link";
  storage_path: string | null;
  external_url: string | null;
  resource_format: ResourceFormat;
  mime_type: string | null;
  file_size_bytes: number | null;
  sort_order: number;
  created_by: string | null;
};

export type AssessmentType = "quiz" | "knowledge_check" | "module_assessment" | "course_assessment";
export type AttemptStatus = "in_progress" | "submitted";

/** An assessment attached to exactly one lesson, module or course. */
export type AssessmentRow = Timestamps &
  Publishable & {
    id: string;
    lesson_id: string | null;
    module_id: string | null;
    course_id: string | null;
    title: string;
    description: string | null;
    assessment_type: AssessmentType;
    pass_mark_percent: number;
    time_limit_seconds: number | null;
    max_attempts: number | null;
    shuffle_questions: boolean;
    shuffle_answers: boolean;
    show_answers_after_submission: boolean;
    show_explanations: boolean;
    required_for_completion: boolean;
    xp_reward: number;
    created_by: string | null;
  };

/** Learner-readable question wording (no correctness). */
export type AssessmentQuestionRow = Timestamps & {
  id: string;
  assessment_id: string;
  question_type: QuestionType;
  prompt: string;
  code: Json | null;
  hint: string | null;
  points: number;
  sort_order: number;
  is_active: boolean;
};

/** Learner-readable option (correctness lives in the admin-only keys table). */
export type AssessmentQuestionOptionRow = Timestamps & {
  id: string;
  question_id: string;
  option_text: string;
  sort_order: number;
};

/** Admin-only answer key. */
export type AssessmentQuestionKeyRow = {
  question_id: string;
  correct_option_ids: string[];
  accepted_answers: string[];
  case_sensitive: boolean;
  explanation: string | null;
  updated_at: string;
};

export type AssessmentAttemptRow = {
  id: string;
  user_id: string;
  assessment_id: string;
  attempt_number: number;
  status: AttemptStatus;
  points_earned: number | null;
  points_available: number | null;
  percent: number | null;
  passed: boolean | null;
  started_at: string;
  expires_at: string | null;
  submitted_at: string | null;
  submission_reason: "learner" | "time_limit" | null;
  created_at: string;
  updated_at: string;
};

export type ExerciseRow = Timestamps &
  Publishable & {
    id: string;
    lesson_id: string | null;
    title: string;
    exercise_type: ExerciseType;
    instructions: Json;
    starter_code: string | null;
    /** @deprecated Phase 1 placeholder; SQL challenges use dataset_id. */
    dataset: string | null;
    level: DifficultyLevel | null;
    xp_reward: number;
    created_by: string | null;
    slug: string | null;
    dataset_id: string | null;
    category: string | null;
    required_for_completion: boolean;
    max_attempts: number | null;
    solution_reveal: "never" | "after_pass";
  };

/** A synthetic SQL training dataset (metadata; the data ships with the app). */
export type SqlDatasetRow = Timestamps &
  Publishable & {
    id: string;
    slug: string;
    version: number;
    name: string;
    description: string | null;
    dialect: "sqlite";
    source_type: "bundled";
    asset_path: string;
    checksum: string;
    schema: Json;
    is_synthetic: boolean;
  };

export type ExerciseHintRow = Timestamps & { id: string; exercise_id: string; hint_text: string; sort_order: number };
export type ExerciseHintRevealRow = { user_id: string; hint_id: string; revealed_at: string };

export type ExerciseAttemptRow = {
  id: string;
  user_id: string;
  exercise_id: string;
  attempt_number: number;
  request_id: string;
  submitted_sql: string;
  execution_status: "success" | "error" | "rejected";
  passed: boolean;
  feedback_code: string;
  result_meta: Json;
  duration_ms: number | null;
  dataset_version: number | null;
  created_at: string;
};

export type ProjectRow = Timestamps &
  Publishable & {
    id: string;
    path_id: string;
    course_id: string | null;
    lesson_id: string | null;
    slug: string;
    title: string;
    summary: string | null;
    project_type: ProjectType;
    brief: Json;
    learning_objectives: Json;
    data_dictionary: Json;
    level: DifficultyLevel | null;
    estimated_hours: number | null;
    xp_reward: number;
    kind: "practical" | "capstone";
    insight_prompt: string | null;
    insight_required: boolean;
    insight_min_chars: number;
    required_for_completion: boolean;
    pass_mark_percent: number;
    max_submissions: number | null;
    portfolio_eligible: boolean;
    estimated_hours_max: number | null;
    dataset_version: string | null;
    declaration_text: string | null;
    recommendations_prompt: string | null;
    recommendations_required: boolean;
    recommendations_min_chars: number;
    created_by: string | null;
  };

export type ProjectCriticalRequirementRow = {
  id: string;
  project_id: string;
  title: string;
  description: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type ProjectReviewCheckRow = {
  id: string;
  submission_id: string;
  requirement_id: string | null;
  requirement_title: string;
  met: boolean;
  sort_order: number;
  created_at: string;
};

export type ProjectRequirementRow = {
  id: string;
  project_id: string;
  section: string;
  title: string;
  description: string | null;
  is_required: boolean;
  criterion_id: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type ProjectDeliverableRow = {
  id: string;
  project_id: string;
  key: string;
  title: string;
  description: string | null;
  is_required: boolean;
  allowed_extensions: string[];
  max_size_bytes: number;
  max_files: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type ProjectRubricCriterionRow = {
  id: string;
  project_id: string;
  title: string;
  description: string | null;
  max_points: number;
  min_points: number | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type ProjectReviewGuideRow = { project_id: string; notes: string; updated_at: string };

export type ProjectFileTypeRow = { extension: string; mime_type: string; magic_hex: string | null; description: string; content_kind: "binary" | "text" };

export type ProjectSubmissionRow = Timestamps & {
  id: string;
  project_id: string;
  user_id: string;
  status: SubmissionStatus;
  submission_number: number | null;
  notes: string | null;
  insight_summary: string | null;
  reflection: string | null;
  recommendations: string | null;
  dataset_version: string | null;
  declaration_text: string | null;
  declaration_accepted_at: string | null;
  feedback: string | null;
  strengths: string | null;
  improvements: string | null;
  next_steps: string | null;
  points_awarded: number | null;
  points_available: number | null;
  score_percent: number | null;
  review_started_at: string | null;
  review_started_by: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  submitted_at: string | null;
};

export type ProjectSubmissionFileRow = {
  id: string;
  submission_id: string;
  deliverable_id: string;
  original_filename: string;
  extension: string;
  mime_type: string;
  declared_size: number;
  size_bytes: number | null;
  storage_path: string;
  upload_status: "pending" | "uploaded";
  scan_status: "not_scanned" | "clean" | "infected" | "error";
  created_at: string;
  uploaded_at: string | null;
};

export type ProjectReviewScoreRow = {
  id: string;
  submission_id: string;
  criterion_id: string | null;
  criterion_title: string;
  max_points: number;
  points: number;
  feedback: string | null;
  sort_order: number;
  created_at: string;
};

export type EnrolmentRow = {
  id: string;
  user_id: string;
  path_id: string;
  status: EnrolmentStatus;
  enrolled_at: string;
  completed_at: string | null;
  updated_at: string;
};

export type LessonProgressRow = {
  id: string;
  user_id: string;
  lesson_id: string;
  status: ProgressStatus;
  started_at: string;
  completed_at: string | null;
  last_viewed_at: string;
  updated_at: string;
};

export type CourseProgressRow = {
  user_id: string;
  course_id: string;
  completed_lessons: number;
  total_lessons: number;
  percent_complete: number;
  status: ProgressStatus;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
};

export type AchievementRow = Timestamps & {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  icon: string | null;
  xp_reward: number;
  criteria: Json;
  sort_order: number;
  status: ContentStatus;
  published_at: string | null;
  category: AchievementCategory;
  badge_reference: string | null;
};

export type UserAchievementRow = {
  user_id: string; achievement_id: string; awarded_at: string; qualifying_event_id: string | null;
  awarded_by: string | null; revoked_at: string | null; revoked_by: string | null; revoke_reason: string | null;
};

export type ExerciseSolutionRow = {
  exercise_id: string; solution: string; checker: Json; updated_at: string; expected_columns: Json | null; expected_rows: Json | null; dataset_checksum: string | null;
  order_matters: boolean; column_match: "names" | "position"; allow_extra_columns: boolean; numeric_tolerance: number; case_sensitive: boolean; ignore_duplicates: boolean; explanation: string | null;
};

export type AdminAuditRow = {
  id: string; actor_id: string | null; actor_label: string | null; action: string; entity_type: string; entity_id: string | null;
  entity_label: string | null; reason: string | null; metadata: Json; created_at: string;
};

export type XpTransactionRow = {
  id: string;
  user_id: string;
  amount: number;
  source_type: XpSource;
  source_id: string | null;
  description: string | null;
  created_by: string | null;
  created_at: string;
  reward_event_id: string | null;
  rule_id: string | null;
  activity_type: string | null;
  transaction_type: "award" | "adjustment";
  reason: string | null;
  reverses_transaction_id: string | null;
  awarded_at: string;
};

export type XpRuleRow = Timestamps & {
  id: string;
  activity_type: RewardEventType;
  xp_amount: number;
  enabled: boolean;
  description: string;
  path_id: string | null;
  course_id: string | null;
  version: number;
};

export type XpLevelRow = { level: number; title: string; min_xp: number; created_at: string };

export type RewardEventRow = {
  id: string;
  user_id: string;
  event_type: RewardEventType;
  reference_id: string;
  occurred_at: string;
  is_backfill: boolean;
  status: "pending" | "processed" | "failed";
  attempts: number;
  last_error: string | null;
  xp_awarded: number;
  processed_at: string | null;
  created_at: string;
};

export type LearningDayRow = { user_id: string; activity_date: string; first_event_id: string | null; first_at: string };

export type RewardNotificationRow = {
  id: string;
  user_id: string;
  kind: RewardNotificationKind;
  title: string;
  body: string | null;
  event_id: string | null;
  created_at: string;
  seen_at: string | null;
};

export type UserStreakRow = {
  user_id: string;
  current_streak: number;
  longest_streak: number;
  last_activity_date: string | null;
  updated_at: string;
};

export type CertificateRow = {
  id: string;
  user_id: string;
  path_id: string | null;
  course_id: string | null;
  certificate_number: string;
  verification_code: string;
  storage_path: string | null;
  issued_at: string;
  created_at: string;
  status: CertificateStatus;
  completed_at: string | null;
  holder_name: string | null;
  path_title: string | null;
  template_version: number;
  issue_event_id: string | null;
  revoked_at: string | null;
  revoked_by: string | null;
  revocation_reason: string | null;
  replaces_certificate_id: string | null;
  correction_reason: string | null;
  corrected_by: string | null;
  updated_at: string;
};

/** Shared shape of the onboarding option tables (learning_goals, experience_levels, tools). */
export type OptionRow = Timestamps & {
  id: string;
  label: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
};
export type ToolRow = Omit<OptionRow, "description">;
export type WeeklyTargetRow = Omit<OptionRow, "description"> & { min_hours: number; max_hours: number | null; target_active_days: number };

export type LearnerPreferencesRow = Timestamps & {
  user_id: string;
  learning_goal_id: string | null;
  experience_level_id: string | null;
  weekly_target_id: string | null;
  tools_answered_at: string | null;
};

export type LearnerToolRow = { user_id: string; tool_id: string; created_at: string };

export type LearningSummaryRow = {
  total_xp: number;
  lessons_completed: number;
  courses_completed: number;
  current_streak: number;
  longest_streak: number;
  achievements_earned: number;
};

export type Database = {
  public: {
    Tables: {
      roles: TableDef<RoleRow, "id" | "name">;
      profiles: TableDef<ProfileRow, "id">;
      user_roles: TableDef<UserRoleRow, "user_id" | "role_id">;
      platform_settings: TableDef<PlatformSettingRow, "key" | "value">;
      learning_paths: TableDef<LearningPathRow, "slug" | "title">;
      courses: TableDef<CourseRow, "path_id" | "slug" | "title">;
      course_prerequisites: TableDef<CoursePrerequisiteRow, "course_id" | "required_course_id">;
      modules: TableDef<ModuleRow, "course_id" | "slug" | "title">;
      module_prerequisites: TableDef<ModulePrerequisiteRow, "module_id" | "required_module_id">;
      lessons: TableDef<LessonRow, "module_id" | "slug" | "title">;
      lesson_resources: TableDef<LessonResourceRow, "lesson_id" | "title" | "resource_type">;
      assessments: TableDef<AssessmentRow, "title">;
      assessment_questions: TableDef<AssessmentQuestionRow, "assessment_id" | "prompt">;
      assessment_question_options: TableDef<AssessmentQuestionOptionRow, "question_id" | "option_text">;
      assessment_question_keys: TableDef<AssessmentQuestionKeyRow, "question_id">;
      assessment_attempts: TableDef<AssessmentAttemptRow, "user_id" | "assessment_id" | "attempt_number">;
      exercises: TableDef<ExerciseRow, "title">;
      sql_datasets: TableDef<SqlDatasetRow, "slug" | "version" | "name" | "asset_path" | "checksum">;
      exercise_hints: TableDef<ExerciseHintRow, "exercise_id" | "hint_text">;
      exercise_solutions: TableDef<ExerciseSolutionRow, "exercise_id" | "solution">;
      exercise_hint_reveals: TableDef<ExerciseHintRevealRow, "user_id" | "hint_id">;
      exercise_attempts: TableDef<ExerciseAttemptRow, "user_id" | "exercise_id">;
      projects: TableDef<ProjectRow, "path_id" | "slug" | "title">;
      project_submissions: TableDef<ProjectSubmissionRow, "project_id">;
      project_requirements: TableDef<ProjectRequirementRow, "project_id" | "title">;
      project_deliverables: TableDef<ProjectDeliverableRow, "project_id" | "key" | "title" | "allowed_extensions" | "max_size_bytes">;
      project_rubric_criteria: TableDef<ProjectRubricCriterionRow, "project_id" | "title" | "max_points">;
      project_review_guides: TableDef<ProjectReviewGuideRow, "project_id" | "notes">;
      project_file_types: TableDef<ProjectFileTypeRow, "extension" | "mime_type" | "description">;
      project_critical_requirements: TableDef<ProjectCriticalRequirementRow, "project_id" | "title">;
      project_review_checks: TableDef<ProjectReviewCheckRow, "submission_id" | "requirement_title" | "met">;
      project_submission_files: TableDef<ProjectSubmissionFileRow, "submission_id" | "deliverable_id" | "original_filename" | "extension" | "mime_type" | "declared_size" | "storage_path">;
      project_review_scores: TableDef<ProjectReviewScoreRow, "submission_id" | "criterion_title" | "max_points" | "points">;
      enrolments: TableDef<EnrolmentRow, "path_id">;
      lesson_progress: TableDef<LessonProgressRow, "user_id" | "lesson_id">;
      course_progress: TableDef<CourseProgressRow, "user_id" | "course_id">;
      achievements: TableDef<AchievementRow, "slug" | "title" | "criteria">;
      user_achievements: TableDef<UserAchievementRow, "user_id" | "achievement_id">;
      xp_transactions: TableDef<XpTransactionRow, "user_id" | "amount" | "source_type">;
      user_streaks: TableDef<UserStreakRow, "user_id">;
      certificates: TableDef<CertificateRow, "user_id" | "certificate_number">;
      xp_rules: TableDef<XpRuleRow, "activity_type" | "xp_amount" | "description">;
      xp_levels: TableDef<XpLevelRow, "level" | "title" | "min_xp">;
      reward_events: TableDef<RewardEventRow, "user_id" | "event_type" | "reference_id" | "occurred_at">;
      learning_days: TableDef<LearningDayRow, "user_id" | "activity_date" | "first_at">;
      reward_notifications: TableDef<RewardNotificationRow, "user_id" | "kind" | "title">;
      admin_audit_log: TableDef<AdminAuditRow, "action" | "entity_type">;
      learning_goals: TableDef<OptionRow, "id" | "label">;
      experience_levels: TableDef<OptionRow, "id" | "label">;
      weekly_learning_targets: TableDef<WeeklyTargetRow, "id" | "label" | "min_hours">;
      tools: TableDef<ToolRow, "id" | "label">;
      learner_preferences: TableDef<LearnerPreferencesRow, "user_id">;
      learner_tools: TableDef<LearnerToolRow, "user_id" | "tool_id">;
    };
    Views: { [_ in never]: never };
    Functions: {
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      start_lesson: { Args: { p_lesson_id: string }; Returns: ProgressStatus };
      complete_lesson: { Args: { p_lesson_id: string }; Returns: Json };
      can_access_lesson: { Args: { p_user_id: string; p_lesson_id: string }; Returns: boolean };
      start_assessment_attempt: { Args: { p_assessment_id: string }; Returns: string };
      save_assessment_answer: { Args: { p_attempt_question_id: string; p_option_ids: string[] | null; p_text: string | null }; Returns: Json };
      submit_assessment_attempt: { Args: { p_attempt_id: string }; Returns: Json };
      get_sql_challenge_key: { Args: { p_exercise_id: string; p_issued_at: number; p_signature: string }; Returns: Json };
      record_sql_attempt: {
        Args: {
          p_exercise_id: string; p_request_id: string; p_sql: string; p_status: string; p_passed: boolean;
          p_feedback_code: string; p_meta: string; p_duration_ms: number | null; p_issued_at: number; p_signature: string;
        };
        Returns: Json;
      };
      get_sql_challenge_solution: { Args: { p_exercise_id: string }; Returns: string };
      start_project_draft: { Args: { p_project_id: string }; Returns: string };
      save_project_draft: { Args: { p_submission_id: string; p_notes: string | null; p_insight_summary: string | null; p_recommendations?: string | null }; Returns: undefined };
      request_project_upload: { Args: { p_submission_id: string; p_deliverable_id: string; p_filename: string; p_size: number }; Returns: Json };
      confirm_project_upload: { Args: { p_file_id: string; p_issued_at: number; p_signature: string }; Returns: Json };
      remove_project_file: { Args: { p_file_id: string }; Returns: string };
      submit_project: { Args: { p_submission_id: string; p_declaration?: boolean }; Returns: Json };
      save_project_reflection: { Args: { p_submission_id: string; p_reflection: string | null }; Returns: undefined };
      can_review_projects: { Args: Record<PropertyKey, never>; Returns: boolean };
      start_project_review: { Args: { p_submission_id: string }; Returns: Json };
      submit_project_review: {
        Args: {
          p_submission_id: string; p_outcome: string; p_scores: Json; p_feedback: string | null; p_strengths: string | null;
          p_improvements: string | null; p_next_steps: string | null; p_expected_updated_at: string; p_checks?: Json;
        };
        Returns: Json;
      };
      get_assessment_attempt: { Args: { p_attempt_id: string }; Returns: Json };
      get_learning_summary: { Args: Record<PropertyKey, never>; Returns: LearningSummaryRow[] };
      ensure_profile: { Args: Record<PropertyKey, never>; Returns: undefined };
      complete_onboarding: { Args: Record<PropertyKey, never>; Returns: Json };
      ensure_default_enrolment: { Args: Record<PropertyKey, never>; Returns: Json };
      sync_my_rewards: { Args: Record<PropertyKey, never>; Returns: number };
      get_reward_summary: { Args: Record<PropertyKey, never>; Returns: Json };
      mark_reward_notifications_seen: { Args: { p_ids: string[] }; Returns: number };
      level_for_xp: { Args: { p_xp: number }; Returns: number };
      verify_certificate: { Args: { p_code: string }; Returns: Json };
      admin_adjust_xp: { Args: { p_user_id: string; p_amount: number; p_reason: string; p_reverses?: string | null; p_request_id?: string | null }; Returns: string };
      admin_export_learner_data: { Args: { p_user_id: string; p_reason: string }; Returns: Record<string, unknown> };
      rate_limit_peek: { Args: { p_key: string; p_limit: number; p_window_seconds: number; p_issued_at: number; p_signature: string }; Returns: { allowed: boolean; retry_after: number } };
      rate_limit_hit: { Args: { p_key: string; p_limit: number; p_window_seconds: number; p_issued_at: number; p_signature: string }; Returns: { allowed: boolean; retry_after: number } };
      revoke_certificate: { Args: { p_certificate_id: string; p_reason: string }; Returns: undefined };
      reissue_certificate: { Args: { p_certificate_id: string; p_holder_name: string; p_reason: string }; Returns: string };
      entity_publish_problems: { Args: { p_type: string; p_id: string }; Returns: string[] };
      curriculum_issues: { Args: Record<PropertyKey, never>; Returns: { entity_type: string; entity_id: string; title: string; status: string; problem: string }[] };
      admin_report: { Args: Record<PropertyKey, never>; Returns: Json };
      admin_save_levels: { Args: { p_levels: Json }; Returns: undefined };
      admin_reorder: { Args: { p_table: string; p_ids: string[] }; Returns: undefined };
      admin_log_action: { Args: { p_action: string; p_entity_type: string; p_entity_id: string; p_entity_label: string; p_reason?: string | null; p_metadata?: Json }; Returns: string };
      admin_correct_lesson_progress: { Args: { p_user_id: string; p_lesson_id: string; p_action: string; p_reason: string }; Returns: Json };
      admin_set_enrolment: { Args: { p_user_id: string; p_path_id: string; p_status: string; p_reason: string }; Returns: string };
      admin_set_user_role: { Args: { p_user_id: string; p_role: string; p_grant: boolean; p_reason: string }; Returns: undefined };
      admin_award_achievement: { Args: { p_user_id: string; p_achievement_id: string; p_reason: string }; Returns: undefined };
      admin_revoke_achievement: { Args: { p_user_id: string; p_achievement_id: string; p_reason: string }; Returns: undefined };
      assessment_problems: { Args: { p_assessment_id: string }; Returns: string[] };
      exercise_problems: { Args: { p_exercise_id: string }; Returns: string[] };
    };
    Enums: {
      content_status: ContentStatus;
      difficulty_level: DifficultyLevel;
      lesson_type: LessonType;
      completion_type: CompletionType;
      progress_status: ProgressStatus;
      enrolment_status: EnrolmentStatus;
      question_type: QuestionType;
      assessment_type: AssessmentType;
      attempt_status: AttemptStatus;
      exercise_type: ExerciseType;
      submission_status: SubmissionStatus;
      xp_source: XpSource;
    };
    CompositeTypes: { [_ in never]: never };
  };
};
