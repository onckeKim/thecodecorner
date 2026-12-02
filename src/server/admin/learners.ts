import "server-only";

import { levelProgress } from "@/lib/rewards/levels";
import { createClient } from "@/lib/supabase/server";
import { DataAccessError } from "@/server/curriculum/service";

/**
 * Learner directory and learning record (admins only: RLS lets admins read these tables).
 * Only what administration needs is loaded; nothing here infers or scores "ability".
 */
export async function searchLearners(f: { q?: string; enrolment?: string; role?: string; page: number; pageSize: number }) {
  const supabase = await createClient();
  let restrict: string[] | null = null;
  if (f.enrolment && ["active", "completed", "withdrawn", "none"].includes(f.enrolment)) {
    if (f.enrolment === "none") {
      const enrolled = (await supabase.from("enrolments").select("user_id")).data ?? [];
      const all = (await supabase.from("profiles").select("id")).data ?? [];
      const set = new Set(enrolled.map((e) => e.user_id));
      restrict = all.map((p) => p.id).filter((id) => !set.has(id));
    } else {
      restrict = ((await supabase.from("enrolments").select("user_id").eq("status", f.enrolment as "active")).data ?? []).map((e) => e.user_id);
    }
  }
  if (f.role && ["admin", "reviewer"].includes(f.role)) {
    const ids = ((await supabase.from("user_roles").select("user_id").eq("role_id", f.role)).data ?? []).map((r) => r.user_id);
    restrict = restrict ? restrict.filter((x) => ids.includes(x)) : ids;
  }
  let q = supabase.from("profiles").select("id, email, display_name, first_name, last_name, onboarding_completed, created_at", { count: "exact" });
  const term = (f.q ?? "").trim().slice(0, 80);
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(term)) q = q.eq("id", term);
  else if (term) {
    const t = term.replace(/[%_,()*]/g, " ").trim();
    q = q.or(`first_name.ilike.%${t}%,last_name.ilike.%${t}%,display_name.ilike.%${t}%,email.ilike.%${t}%`);
  }
  if (restrict) q = q.in("id", restrict.length ? restrict.slice(0, 1000) : ["00000000-0000-0000-0000-000000000000"]);
  const from = (f.page - 1) * f.pageSize;
  const { data, error, count } = await q.order("created_at", { ascending: false }).range(from, from + f.pageSize - 1);
  if (error) throw new DataAccessError("learners", error);
  const ids = (data ?? []).map((p) => p.id);
  const [enrol, roles, paths] = ids.length
    ? await Promise.all([
        supabase.from("enrolments").select("user_id, status, path_id").in("user_id", ids),
        supabase.from("user_roles").select("user_id, role_id").in("user_id", ids),
        supabase.from("learning_paths").select("id, title"),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];
  const pt = new Map((paths.data ?? []).map((p) => [p.id, p.title]));
  return {
    total: count ?? 0,
    learners: (data ?? []).map((p) => ({
      ...p,
      name: [p.first_name, p.last_name].filter(Boolean).join(" ") || p.display_name,
      enrolments: (enrol.data ?? []).filter((e) => e.user_id === p.id).map((e) => `${pt.get(e.path_id) ?? "Path"} (${e.status})`),
      roles: (roles.data ?? []).filter((r) => r.user_id === p.id && r.role_id !== "learner").map((r) => r.role_id),
    })),
  };
}

export async function getLearnerRecord(id: string) {
  const supabase = await createClient();
  const { data: profile, error } = await supabase.from("profiles")
    .select("id, email, display_name, first_name, last_name, timezone, onboarding_completed, onboarding_completed_at, created_at").eq("id", id).maybeSingle();
  if (error) throw new DataAccessError("the learner", error);
  if (!profile) return null;
  const [prefs, roles, enrolments, paths, courses, courseProgress, lessonProgress, lessons, modules, attempts, assessments, sqlAttempts, exercises, subs, projects, xp, levels, achievements, earned, certs, streak, goals, targets] = await Promise.all([
    supabase.from("learner_preferences").select("learning_goal_id, experience_level_id, weekly_target_id").eq("user_id", id).maybeSingle(),
    supabase.from("user_roles").select("role_id, granted_at").eq("user_id", id),
    supabase.from("enrolments").select("id, path_id, status, enrolled_at, completed_at").eq("user_id", id),
    supabase.from("learning_paths").select("id, title, status").order("sort_order"),
    supabase.from("courses").select("id, title, path_id, status, sort_order").order("sort_order"),
    supabase.from("course_progress").select("course_id, completed_lessons, total_lessons, percent_complete, status, completed_at").eq("user_id", id),
    supabase.from("lesson_progress").select("lesson_id, status, completed_at, last_viewed_at").eq("user_id", id),
    supabase.from("lessons").select("id, title, module_id, completion_type, status, is_required, sort_order").neq("status", "archived"),
    supabase.from("modules").select("id, title, course_id, sort_order"),
    supabase.from("assessment_attempts").select("assessment_id, status, passed, percent, submitted_at").eq("user_id", id),
    supabase.from("assessments").select("id, title"),
    supabase.from("exercise_attempts").select("exercise_id, passed, created_at").eq("user_id", id),
    supabase.from("exercises").select("id, title"),
    supabase.from("project_submissions").select("id, project_id, submission_number, status, score_percent, submitted_at, reviewed_at").eq("user_id", id).neq("status", "draft").order("submitted_at", { ascending: false }),
    supabase.from("projects").select("id, title, kind"),
    supabase.from("xp_transactions").select("id, amount, description, transaction_type, reason, awarded_at").eq("user_id", id).order("awarded_at", { ascending: false }),
    supabase.from("xp_levels").select("level, title, min_xp").order("min_xp"),
    supabase.from("achievements").select("id, title, status").order("sort_order"),
    supabase.from("user_achievements").select("achievement_id, awarded_at, revoked_at, revoke_reason, awarded_by").eq("user_id", id),
    supabase.from("certificates").select("id, certificate_number, status, issued_at, path_title").eq("user_id", id).order("issued_at", { ascending: false }),
    supabase.from("user_streaks").select("current_streak, longest_streak, last_activity_date").eq("user_id", id).maybeSingle(),
    supabase.from("learning_goals").select("id, label"),
    supabase.from("weekly_learning_targets").select("id, label"),
  ]);
  const totalXp = (xp.data ?? []).reduce((n, t) => n + t.amount, 0);
  const at = new Map((assessments.data ?? []).map((a) => [a.id, a.title]));
  const assessmentSummary = [...new Set((attempts.data ?? []).filter((a) => a.status === "submitted").map((a) => a.assessment_id))].map((aid) => {
    const rows = (attempts.data ?? []).filter((a) => a.assessment_id === aid && a.status === "submitted");
    return { title: at.get(aid) ?? "Assessment", attempts: rows.length, best: Math.max(...rows.map((r) => Number(r.percent ?? 0))), passed: rows.some((r) => r.passed) };
  });
  const et = new Map((exercises.data ?? []).map((e) => [e.id, e.title]));
  const passedChallenges = [...new Set((sqlAttempts.data ?? []).filter((a) => a.passed).map((a) => a.exercise_id))].map((eid) => et.get(eid) ?? "Challenge");
  const pj = new Map((projects.data ?? []).map((p) => [p.id, p]));
  const lp = new Map((lessonProgress.data ?? []).map((l) => [l.lesson_id, l]));
  const mods = new Map((modules.data ?? []).map((m) => [m.id, m]));
  const enrolledPaths = new Set((enrolments.data ?? []).map((e) => e.path_id));
  const pathCourses = (courses.data ?? []).filter((c) => enrolledPaths.has(c.path_id) && c.status !== "archived");
  const lessonsByCourse = pathCourses.map((c) => ({
    course: c,
    progress: (courseProgress.data ?? []).find((p) => p.course_id === c.id) ?? null,
    lessons: (lessons.data ?? [])
      .filter((l) => mods.get(l.module_id)?.course_id === c.id)
      .sort((a, b) => (mods.get(a.module_id)?.sort_order ?? 0) - (mods.get(b.module_id)?.sort_order ?? 0) || a.sort_order - b.sort_order)
      .map((l) => ({ ...l, progress: lp.get(l.id) ?? null })),
  }));
  return {
    profile,
    name: [profile.first_name, profile.last_name].filter(Boolean).join(" ") || profile.display_name,
    goal: (goals.data ?? []).find((g) => g.id === prefs.data?.learning_goal_id)?.label ?? null,
    weekly: (targets.data ?? []).find((t) => t.id === prefs.data?.weekly_target_id)?.label ?? null,
    roles: (roles.data ?? []).map((r) => r.role_id),
    enrolments: (enrolments.data ?? []).map((e) => ({ ...e, title: (paths.data ?? []).find((p) => p.id === e.path_id)?.title ?? "Path" })),
    availablePaths: (paths.data ?? []).filter((p) => p.status === "published" && !enrolledPaths.has(p.id)),
    lessonsByCourse,
    assessmentSummary,
    passedChallenges,
    submissions: (subs.data ?? []).map((s) => ({ ...s, title: pj.get(s.project_id)?.title ?? "Project", kind: pj.get(s.project_id)?.kind ?? "practical" })),
    xp: { total: totalXp, level: levelProgress(totalXp, (levels.data ?? []).map((l) => ({ level: l.level, title: l.title, minXp: l.min_xp }))), recent: (xp.data ?? []).slice(0, 15) },
    streak: streak.data,
    achievements: (achievements.data ?? []).map((a) => ({ ...a, award: (earned.data ?? []).find((e) => e.achievement_id === a.id) ?? null })),
    certificates: certs.data ?? [],
  };
}
