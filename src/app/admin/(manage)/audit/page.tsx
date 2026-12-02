import type { Metadata } from "next";

import { Pagination, pageFrom } from "@/components/admin/pagination";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Audit log" };
const PAGE = 40;
const fmt = (iso: string) => new Date(iso).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

type Props = { searchParams: Promise<{ actor?: string; action?: string; entity_type?: string; entity?: string; from?: string; to?: string; page?: string }> };

/** Append-only administrative history (database triggers and trusted functions write it; nobody can edit it). */
export default async function AuditPage({ searchParams }: Props) {
  const sp = await searchParams;
  const page = pageFrom(sp.page);
  const supabase = await createClient();
  let q = supabase.from("admin_audit_log").select("id, actor_id, actor_label, action, entity_type, entity_id, entity_label, reason, metadata, created_at", { count: "exact" });
  // Literal search: strip PostgREST syntax characters and escape LIKE wildcards (_ is common in action names).
  const clean = (v?: string) => (v ?? "").trim().slice(0, 80).replace(/[%,()*\\]/g, " ").trim();
  const like = (v: string) => v.replace(/_/g, "\\_");
  if (clean(sp.actor)) q = q.ilike("actor_label", `%${like(clean(sp.actor))}%`);
  if (clean(sp.action)) q = q.ilike("action", `%${like(clean(sp.action))}%`);
  if (clean(sp.entity_type)) q = q.eq("entity_type", clean(sp.entity_type));
  if (/^[0-9a-f-]{36}$/.test(sp.entity ?? "")) q = q.or(`entity_id.ilike.%${sp.entity}%,metadata->>learner_id.eq.${sp.entity}`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "")) q = q.gte("created_at", `${sp.from}T00:00:00+02:00`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "")) q = q.lte("created_at", `${sp.to}T23:59:59+02:00`);
  const from = (page - 1) * PAGE;
  const { data, count, error } = await q.order("created_at", { ascending: false }).range(from, from + PAGE - 1);
  const types = ["learning_paths", "courses", "modules", "lessons", "lesson_resources", "assessments", "assessment_questions", "assessment_question_keys", "exercises", "exercise_solutions", "exercise_hints",
    "projects", "project_rubric_criteria", "project_requirements", "project_deliverables", "project_critical_requirements", "project_submissions", "lesson_progress", "enrolments", "user_roles",
    "xp_rules", "xp_levels", "xp_transactions", "achievements", "user_achievements", "certificates", "platform_settings", "storage"];
  return (
    <>
      <PageHeader eyebrow="Platform" title="Audit log" description="Administrative changes, newest first. Entries can't be edited or deleted. Times are South African time." />
      <form className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-label="Filter the audit log">
        <div className="field"><label htmlFor="a-actor">Admin</label><input id="a-actor" name="actor" className="input" defaultValue={sp.actor ?? ""} placeholder="Name" /></div>
        <div className="field"><label htmlFor="a-action">Action</label><input id="a-action" name="action" className="input" defaultValue={sp.action ?? ""} placeholder="e.g. published, revoked" /></div>
        <div className="field"><label htmlFor="a-type">Entity type</label><select id="a-type" name="entity_type" className="input" defaultValue={sp.entity_type ?? ""}><option value="">Any</option>{types.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}</select></div>
        <div className="field"><label htmlFor="a-from">From</label><input id="a-from" name="from" type="date" className="input" defaultValue={sp.from ?? ""} /></div>
        <div className="field"><label htmlFor="a-to">To</label><input id="a-to" name="to" type="date" className="input" defaultValue={sp.to ?? ""} /></div>
        <div className="flex items-end">{sp.entity && <input type="hidden" name="entity" value={sp.entity} />}<button className="btn btn--ghost" type="submit">Filter</button></div>
      </form>
      {error ? <p className="text-error">The audit log couldn&rsquo;t be loaded.</p> : data?.length ? (
        <div className="table-wrap" tabIndex={0}>
          <table className="data"><caption className="sr-only">Audit entries</caption>
            <thead><tr><th scope="col">When</th><th scope="col">Admin</th><th scope="col">Action</th><th scope="col">Item</th><th scope="col">Reason / details</th></tr></thead>
            <tbody>{data.map((e) => {
              const meta = e.metadata as Record<string, unknown>;
              const changes = meta?.changes as Record<string, { from?: unknown; to?: unknown; changed?: boolean }> | undefined;
              return (
                <tr key={e.id}>
                  <td className="whitespace-nowrap text-xs">{fmt(e.created_at)}</td>
                  <td>{e.actor_label ?? "—"}</td>
                  <td className="font-code text-xs">{e.action}</td>
                  <td>{e.entity_label ?? "—"}<span className="block font-code text-[0.7rem] text-subtle break-all">{e.entity_type}{e.entity_id ? ` · ${e.entity_id}` : ""}</span></td>
                  <td className="text-sm">
                    {e.reason && <p className="m-0"><b>Reason:</b> {e.reason}</p>}
                    {changes && <ul className="m-0 list-none p-0 text-xs text-muted">{Object.entries(changes).slice(0, 8).map(([k, v]) => <li key={k}>{k}: {v.changed ? "changed" : `${JSON.stringify(v.from)} → ${JSON.stringify(v.to)}`.slice(0, 160)}</li>)}</ul>}
                    {!changes && meta && Object.keys(meta).length > 0 && <p className="m-0 text-xs text-muted break-all">{JSON.stringify(meta).slice(0, 220)}</p>}
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      ) : <EmptyState title="No audit entries match" />}
      <Pagination page={page} pageSize={PAGE} total={count ?? 0} basePath="/admin/audit" params={{ actor: sp.actor, action: sp.action, entity_type: sp.entity_type, entity: sp.entity, from: sp.from, to: sp.to }} />
    </>
  );
}
