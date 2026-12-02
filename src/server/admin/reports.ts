import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { DataAccessError } from "@/server/curriculum/service";

/** Shape of public.admin_report() (computed in the database, admin-only). */
export type AdminReport = {
  learners: { total: number; onboarded: number; active_enrolments: number; completed_enrolments: number; withdrawn_enrolments: number };
  paths: { id: string; title: string; status: string; active: number; completed: number; stages: { course: string; learners: number }[] }[];
  assessments: { id: string; title: string; required: boolean; attempts: number; passed_attempts: number; learners_attempted: number; learners_passed: number }[];
  projects: { id: string; title: string; kind: string; awaiting_review: number; changes_requested: number; not_passed: number; passed: number }[];
  reviews: { awaiting: number; in_review: number; capstones_awaiting: number; oldest_waiting: string | null };
  certificates: { active: number; revoked: number; superseded: number };
  curriculum: Record<string, { published: number; draft: number; archived: number }>;
  rewards: { failed_events: number; pending_events: number; xp_awarded: number; adjustments: number };
  generated_at: string;
};

export const getAdminReport = cache(async (): Promise<AdminReport> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_report");
  if (error) throw new DataAccessError("the admin report", error);
  return data as unknown as AdminReport;
});

export type CurriculumIssue = { entityType: string; entityId: string; title: string; status: string; problem: string };

export const ISSUE_ROUTE: Record<string, string> = {
  lesson: "/admin/lessons", project: "/admin/projects", assessment: "/admin/assessments", exercise: "/admin/sql-challenges", course: "/admin/courses", module: "/admin/modules",
};

export const getCurriculumIssues = cache(async (): Promise<CurriculumIssue[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("curriculum_issues");
  if (error) throw new DataAccessError("curriculum health", error);
  return ((data ?? []) as { entity_type: string; entity_id: string; title: string; status: string; problem: string }[]).map((r) => ({
    entityType: r.entity_type, entityId: r.entity_id, title: r.title, status: r.status,
    problem: r.problem.replace(/Question [0-9a-f-]{36}/g, "A question"),
  }));
});

/** Percentage helper that never divides by zero; null when there is no denominator. */
export const rate = (num: number, den: number): number | null => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);
