"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

import { adminAction, AdminInputError, fail, must, ok, one, type ActionResult } from "./guard";
import { checkbox, optNumber, optText, parseForm, reqNumber, reqText, updateIfUnchanged, uuidOrNull } from "./forms";

const done = (message: string, redirectTo?: string) => {
  revalidatePath("/", "layout");
  return ok(message, redirectTo ? { redirectTo } : {});
};

const assessmentSchema = z.object({
  id: uuidOrNull.optional(),
  _updated_at: z.string().optional(),
  lesson_id: z.uuid("Choose the lesson this assessment belongs to"),
  title: reqText(160, "A title"),
  description: optText(2000),
  assessment_type: z.enum(["quiz", "knowledge_check", "module_assessment", "course_assessment"]),
  pass_mark_percent: reqNumber(1, 100),
  max_attempts: optNumber(1, 100, true),
  time_limit_minutes: optNumber(1, 600, true),
  shuffle_questions: checkbox,
  shuffle_answers: checkbox,
  show_answers_after_submission: checkbox,
  show_explanations: checkbox,
  required_for_completion: checkbox,
});

export async function saveAssessmentAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parseForm(assessmentSchema, formData);
    const payload = {
      lesson_id: f.lesson_id, title: f.title, description: f.description, assessment_type: f.assessment_type, pass_mark_percent: f.pass_mark_percent,
      max_attempts: f.max_attempts, time_limit_seconds: f.time_limit_minutes ? f.time_limit_minutes * 60 : null, shuffle_questions: f.shuffle_questions,
      shuffle_answers: f.shuffle_answers, show_answers_after_submission: f.show_answers_after_submission, show_explanations: f.show_explanations,
      required_for_completion: f.required_for_completion,
    };
    const supabase = await createClient();
    if (!f.id) {
      const row = one(await supabase.from("assessments").insert(payload).select("id").single());
      return done("Assessment created as a draft. Add questions next.", `/admin/assessments/${row.id}`);
    }
    return (await updateIfUnchanged("assessments", f.id, f._updated_at, payload)) ?? done("Saved.");
  });
}

const questionSchema = z.object({
  assessment_id: z.uuid(),
  id: uuidOrNull.optional(),
  _updated_at: z.string().optional(),
  question_type: z.enum(["single_choice", "multiple_choice", "true_false", "short_answer"]),
  prompt: reqText(2000, "The question text"),
  code: optText(5000),
  code_language: z.enum(["sql", "dax", "excel", "python", "text"]).default("sql"),
  hint: optText(500),
  explanation: optText(2000),
  points: reqNumber(1, 100),
  is_active: checkbox,
  accepted_answers: optText(2000),
  case_sensitive: checkbox,
  tf_correct: z.enum(["true", "false"]).optional(),
});

type OptionInput = { id: string | null; text: string; correct: boolean };

/**
 * Saves a question with its options and answer key in one step. The answer key lives in an
 * admin-only table; learners only ever receive questions and options (never the key).
 * Validation mirrors the scoring rules: single choice = exactly one correct option, multiple
 * response = at least one, true/false = True/False with one correct, short answer = at least
 * one accepted answer, and every question scores at least 1 point.
 */
export async function saveQuestionAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const f = parseForm(questionSchema, formData);
    const supabase = await createClient();
    const a = one(await supabase.from("assessments").select("id, status").eq("id", f.assessment_id).maybeSingle());

    // Options come as option_text[i], option_id[i], option_correct[i]
    const opts: OptionInput[] = [];
    for (let i = 0; i < 12; i++) {
      const text = String(formData.get(`option_text_${i}`) ?? "").trim();
      if (!text) continue;
      const rawId = String(formData.get(`option_id_${i}`) ?? "");
      opts.push({ id: /^[0-9a-f-]{36}$/.test(rawId) ? rawId : null, text: text.slice(0, 500), correct: f.question_type === "single_choice" ? formData.get("single_correct") === String(i) : formData.has(`option_correct_${i}`) });
    }
    const answers = (f.accepted_answers ?? "").split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 20);
    let finalOpts: OptionInput[] = [];
    if (f.question_type === "true_false") {
      if (!f.tf_correct) throw new AdminInputError("Check the highlighted fields.", { tf_correct: "Choose whether the statement is true or false." });
      const existing = must(f.id ? await supabase.from("assessment_question_options").select("id, option_text").eq("question_id", f.id) : { data: [], error: null }) ?? [];
      finalOpts = ["True", "False"].map((t) => ({ id: existing.find((o) => o.option_text === t)?.id ?? null, text: t, correct: f.tf_correct === t.toLowerCase() }));
    } else if (f.question_type === "short_answer") {
      if (!answers.length) throw new AdminInputError("Check the highlighted fields.", { accepted_answers: "Add at least one accepted answer (one per line)." });
    } else {
      if (opts.length < 2) throw new AdminInputError("Add at least two answer options.", { option_text_0: "Add at least two answer options." });
      const correct = opts.filter((o) => o.correct).length;
      if (f.question_type === "single_choice" && correct !== 1) throw new AdminInputError("A single-choice question needs exactly one correct option.", { option_text_0: "Mark exactly one option as correct." });
      if (f.question_type === "multiple_choice" && correct < 1) throw new AdminInputError("A multiple-response question needs at least one correct option.", { option_text_0: "Mark at least one option as correct." });
      if (new Set(opts.map((o) => o.text.toLowerCase())).size !== opts.length) throw new AdminInputError("Options must be different from each other.", { option_text_0: "Two options have the same text." });
      finalOpts = opts;
    }
    if (a.status === "published" && !f.is_active) {
      const others = must(await supabase.from("assessment_questions").select("id").eq("assessment_id", a.id).eq("is_active", true).neq("id", f.id ?? "00000000-0000-0000-0000-000000000000"));
      if (!others?.length) return fail("A published assessment needs at least one active question.");
    }

    const qPayload = {
      assessment_id: f.assessment_id, question_type: f.question_type, prompt: f.prompt, hint: f.hint, points: f.points, is_active: f.is_active,
      code: f.code ? { language: f.code_language, code: f.code } : null,
    };
    let qid = f.id ?? null;
    if (!qid) {
      const last = must(await supabase.from("assessment_questions").select("sort_order").eq("assessment_id", f.assessment_id).order("sort_order", { ascending: false }).limit(1));
      qid = one(await supabase.from("assessment_questions").insert({ ...qPayload, sort_order: (last?.[0]?.sort_order ?? 0) + 10 }).select("id").single()).id;
    } else {
      const conflict = await updateIfUnchanged("assessment_questions", qid, f._updated_at, qPayload);
      if (conflict) return conflict;
    }

    // Options: update / insert / remove (attempts keep their own snapshot of the options).
    const existing = must(await supabase.from("assessment_question_options").select("id").eq("question_id", qid)) ?? [];
    const keepIds = finalOpts.map((o) => o.id).filter(Boolean) as string[];
    const removeIds = existing.map((o) => o.id).filter((x) => !keepIds.includes(x));
    if (removeIds.length) must(await supabase.from("assessment_question_options").delete().in("id", removeIds).select("id"));
    const correctIds: string[] = [];
    for (const [i, o] of finalOpts.entries()) {
      let oid = o.id && existing.some((e) => e.id === o.id) ? o.id : null;
      if (oid) must(await supabase.from("assessment_question_options").update({ option_text: o.text, sort_order: (i + 1) * 10 }).eq("id", oid).select("id"));
      else oid = one(await supabase.from("assessment_question_options").insert({ question_id: qid, option_text: o.text, sort_order: (i + 1) * 10 }).select("id").single()).id;
      if (o.correct) correctIds.push(oid);
    }
    must(await supabase.from("assessment_question_keys").upsert({
      question_id: qid, correct_option_ids: correctIds, accepted_answers: f.question_type === "short_answer" ? answers : [],
      case_sensitive: f.question_type === "short_answer" ? f.case_sensitive : false, explanation: f.explanation,
    }).select("question_id"));
    return done(f.id ? "Question saved." : "Question added.", `/admin/assessments/${f.assessment_id}`);
  });
}

/** Deletes a question (attempts keep their own copy of it). */
export async function deleteQuestionAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const id = z.uuid().parse(formData.get("id"));
    const supabase = await createClient();
    const q = one(await supabase.from("assessment_questions").select("assessment_id, is_active").eq("id", id).maybeSingle());
    const a = one(await supabase.from("assessments").select("status").eq("id", q.assessment_id).single());
    if (a.status === "published" && q.is_active) {
      const others = must(await supabase.from("assessment_questions").select("id").eq("assessment_id", q.assessment_id).eq("is_active", true).neq("id", id));
      if (!others?.length) return fail("This is the only active question of a published assessment. Add another question or unpublish the assessment first.");
    }
    must(await supabase.from("assessment_questions").delete().eq("id", id).select("id"));
    return done("Question deleted.");
  });
}
