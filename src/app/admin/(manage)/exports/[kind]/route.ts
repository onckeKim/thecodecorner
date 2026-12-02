import { NextResponse, type NextRequest } from "next/server";

import { toCsv } from "@/lib/admin/csv";
import { createClient } from "@/lib/supabase/server";
import { getAdminReport } from "@/server/admin/reports";
import { getViewer } from "@/server/auth/session";

const csv = toCsv;

/**
 * Admin-only CSV exports of operational records. No passwords, auth data, answer keys,
 * expected SQL results or storage paths are included. Each export is audited.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  const viewer = await getViewer();
  if (!viewer?.isAdmin) return new NextResponse("Not found.", { status: 404 });
  const supabase = await createClient();
  const names = async () => new Map(((await supabase.from("profiles").select("id, display_name, email")).data ?? []).map((p) => [p.id, p]));
  let body: string;
  switch (kind) {
    case "enrolments": {
      const [e, p, n] = await Promise.all([supabase.from("enrolments").select("user_id, path_id, status, enrolled_at, completed_at"), supabase.from("learning_paths").select("id, title"), names()]);
      const pt = new Map((p.data ?? []).map((x) => [x.id, x.title]));
      body = csv(["learner_id", "learner_name", "email", "path", "status", "enrolled_at", "completed_at"], (e.data ?? []).map((x) => [x.user_id, n.get(x.user_id)?.display_name, n.get(x.user_id)?.email, pt.get(x.path_id), x.status, x.enrolled_at, x.completed_at]));
      break;
    }
    case "progress": {
      const [cp, c, n] = await Promise.all([supabase.from("course_progress").select("user_id, course_id, completed_lessons, total_lessons, percent_complete, status, completed_at"), supabase.from("courses").select("id, title"), names()]);
      const ct = new Map((c.data ?? []).map((x) => [x.id, x.title]));
      body = csv(["learner_id", "learner_name", "course", "completed_lessons", "required_lessons", "percent_complete", "status", "completed_at"], (cp.data ?? []).map((x) => [x.user_id, n.get(x.user_id)?.display_name, ct.get(x.course_id), x.completed_lessons, x.total_lessons, x.percent_complete, x.status, x.completed_at]));
      break;
    }
    case "assessments": {
      const r = await getAdminReport();
      body = csv(["assessment", "required", "submitted_attempts", "passed_attempts", "learners_attempted", "learners_passed"], r.assessments.map((a) => [a.title, a.required, a.attempts, a.passed_attempts, a.learners_attempted, a.learners_passed]));
      break;
    }
    case "submissions": {
      const [s, p, n] = await Promise.all([supabase.from("project_submissions").select("user_id, project_id, submission_number, status, score_percent, submitted_at, reviewed_at").neq("status", "draft"), supabase.from("projects").select("id, title, kind"), names()]);
      const pt = new Map((p.data ?? []).map((x) => [x.id, x]));
      body = csv(["learner_id", "learner_name", "project", "kind", "submission_number", "status", "score_percent", "submitted_at", "reviewed_at"], (s.data ?? []).map((x) => [x.user_id, n.get(x.user_id)?.display_name, pt.get(x.project_id)?.title, pt.get(x.project_id)?.kind, x.submission_number, x.status, x.score_percent, x.submitted_at, x.reviewed_at]));
      break;
    }
    case "certificates": {
      const c = await supabase.from("certificates").select("certificate_number, holder_name, path_title, status, completed_at, issued_at, revoked_at");
      body = csv(["certificate_number", "holder_name", "path", "status", "completed_at", "issued_at", "revoked_at"], (c.data ?? []).map((x) => [x.certificate_number, x.holder_name, x.path_title, x.status, x.completed_at, x.issued_at, x.revoked_at]));
      break;
    }
    default:
      return new NextResponse("Not found.", { status: 404 });
  }
  await supabase.rpc("admin_log_action", { p_action: "export.downloaded", p_entity_type: "export", p_entity_id: kind, p_entity_label: `${kind}.csv` });
  return new NextResponse(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="tcc-${kind}-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "private, no-store" } });
}
