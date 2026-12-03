import "server-only";

import { createClient } from "@/lib/supabase/server";
import { DataAccessError } from "@/server/curriculum/service";

/** Admin reads of assessments, including answer keys (admin-only table, protected by RLS). */
export async function listAssessments(filter: { status?: string }) {
  const supabase = await createClient();
  let q = supabase.from("assessments").select("id, title, status, assessment_type, lesson_id, module_id, course_id, pass_mark_percent, required_for_completion, updated_at").order("title");
  if (filter.status) q = q.eq("status", filter.status as "draft");
  const [a, questions, lessons, attempts] = await Promise.all([
    q,
    supabase.from("assessment_questions").select("assessment_id, is_active"),
    supabase.from("lessons").select("id, title"),
    supabase.from("assessment_attempts").select("assessment_id").eq("status", "submitted"),
  ]);
  if (a.error) throw new DataAccessError("assessments", a.error);
  const lt = new Map((lessons.data ?? []).map((l) => [l.id, l.title]));
  return (a.data ?? []).map((x) => ({
    ...x,
    lessonTitle: x.lesson_id ? lt.get(x.lesson_id) ?? "" : x.module_id ? "Module assessment" : "Course assessment",
    questions: (questions.data ?? []).filter((q) => q.assessment_id === x.id && q.is_active).length,
    attempts: (attempts.data ?? []).filter((t) => t.assessment_id === x.id).length,
  }));
}

export type AdminQuestion = {
  id: string; question_type: string; prompt: string; code: { language?: string; code?: string } | null; hint: string | null; points: number; sort_order: number; is_active: boolean; updated_at: string;
  options: { id: string; option_text: string; sort_order: number }[];
  key: { correct_option_ids: string[]; accepted_answers: string[]; case_sensitive: boolean; explanation: string | null } | null;
};

export async function getAssessment(id: string) {
  const supabase = await createClient();
  const { data: a, error } = await supabase.from("assessments")
    .select("id, title, description, status, assessment_type, lesson_id, module_id, course_id, pass_mark_percent, max_attempts, time_limit_seconds, shuffle_questions, shuffle_answers, show_answers_after_submission, show_explanations, required_for_completion, updated_at")
    .eq("id", id).maybeSingle();
  if (error) throw new DataAccessError("the assessment", error);
  if (!a) return null;
  const [qs, attempts, problems] = await Promise.all([
    supabase.from("assessment_questions").select("id, question_type, prompt, code, hint, points, sort_order, is_active, updated_at").eq("assessment_id", id).order("sort_order"),
    supabase.from("assessment_attempts").select("id", { count: "exact", head: true }).eq("assessment_id", id),
    supabase.rpc("entity_publish_problems", { p_type: "assessment", p_id: id }),
  ]);
  const ids = (qs.data ?? []).map((q) => q.id);
  const [opts, keys] = ids.length
    ? await Promise.all([
        supabase.from("assessment_question_options").select("id, question_id, option_text, sort_order").in("question_id", ids).order("sort_order"),
        supabase.from("assessment_question_keys").select("question_id, correct_option_ids, accepted_answers, case_sensitive, explanation").in("question_id", ids),
      ])
    : [{ data: [] }, { data: [] }];
  const questions: AdminQuestion[] = (qs.data ?? []).map((q) => ({
    ...q,
    code: (q.code as AdminQuestion["code"]) ?? null,
    options: (opts.data ?? []).filter((o) => o.question_id === q.id),
    key: (keys.data ?? []).find((k) => k.question_id === q.id) ?? null,
  }));
  const labels = new Map(questions.map((q, i) => [q.id, `Question ${i + 1}`]));
  return {
    assessment: a,
    questions,
    attempts: attempts.count ?? 0,
    problems: ((problems.data as string[] | null) ?? []).map((p) => p.replace(/Question ([0-9a-f-]{36})/g, (_, qid: string) => labels.get(qid) ?? "A question")),
  };
}
