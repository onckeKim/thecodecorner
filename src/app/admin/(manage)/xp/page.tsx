import type { Metadata } from "next";
import Link from "next/link";

import { Pagination, pageFrom } from "@/components/admin/pagination";
import { ACTIVITY_LABELS, LevelsForm, XpRuleForm } from "@/components/admin/reward-forms";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { getAdminReport } from "@/server/admin/reports";

export const metadata: Metadata = { title: "XP & levels" };
const PAGE = 30;

export default async function AdminXpPage({ searchParams }: { searchParams: Promise<{ page?: string; type?: string }> }) {
  const sp = await searchParams;
  const page = pageFrom(sp.page);
  const supabase = await createClient();
  let tq = supabase.from("xp_transactions").select("id, user_id, amount, description, transaction_type, reason, awarded_at", { count: "exact" });
  if (sp.type === "adjustment" || sp.type === "award") tq = tq.eq("transaction_type", sp.type);
  const from = (page - 1) * PAGE;
  const [rules, levels, tx, report] = await Promise.all([
    supabase.from("xp_rules").select("id, activity_type, xp_amount, enabled, description, path_id, course_id, updated_at").order("activity_type"),
    supabase.from("xp_levels").select("level, title, min_xp").order("level"),
    tq.order("awarded_at", { ascending: false }).range(from, from + PAGE - 1),
    getAdminReport(),
  ]);
  const ids = [...new Set((tx.data ?? []).map((t) => t.user_id))];
  const names = new Map(((ids.length ? (await supabase.from("profiles").select("id, display_name").in("id", ids)).data : []) ?? []).map((p) => [p.id, p.display_name]));
  return (
    <>
      <PageHeader eyebrow="Rewards" title="XP & levels" description={`XP is a ledger: ${report.rewards.xp_awarded} XP awarded so far, ${report.rewards.adjustments} adjustment${report.rewards.adjustments === 1 ? "" : "s"}. Adjust a learner's XP from their learner record.`} />
      {report.rewards.failed_events > 0 && <p className="mb-4 text-sm text-error">{report.rewards.failed_events} reward event(s) failed to process. They are retried automatically when the learner next visits their dashboard.</p>}
      <section className="card mb-6 grid gap-4" aria-labelledby="rules"><h2 id="rules" className="text-xl">XP rules</h2>
        <p className="text-sm text-muted">Changes apply to completions from now on. XP already awarded stays as it was (each award is a stored transaction).</p>
        {(rules.data ?? []).map((r) => (
          <div key={r.id} className="border-b border-line pb-3 last:border-0">
            <XpRuleForm rule={r} />
            {(r.path_id || r.course_id) && <p className="mt-1 text-xs text-muted">Scoped to a specific {r.course_id ? "course" : "path"}: {ACTIVITY_LABELS[r.activity_type]}</p>}
          </div>
        ))}
      </section>
      <section className="card mb-6 grid gap-3" aria-labelledby="levels"><h2 id="levels" className="text-xl">Levels</h2><LevelsForm levels={levels.data ?? []} /></section>
      <section className="grid gap-3" aria-labelledby="tx">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="tx" className="text-xl">Transactions</h2>
          <form className="flex items-end gap-2" aria-label="Filter transactions">
            <div className="field"><label htmlFor="f-t">Type</label><select id="f-t" name="type" className="input" defaultValue={sp.type ?? ""}><option value="">All</option><option value="award">Awards</option><option value="adjustment">Adjustments</option></select></div>
            <button className="btn btn--ghost" type="submit">Filter</button>
          </form>
        </div>
        <div className="table-wrap" tabIndex={0}>
          <table className="data"><caption className="sr-only">XP transactions</caption>
            <thead><tr><th scope="col">When</th><th scope="col">Learner</th><th scope="col">What</th><th scope="col">XP</th></tr></thead>
            <tbody>{(tx.data ?? []).map((t) => (
              <tr key={t.id}><td className="whitespace-nowrap">{formatDate(t.awarded_at)}</td><td><Link className="link" href={`/admin/learners/${t.user_id}`}>{names.get(t.user_id) ?? "Learner"}</Link></td>
                <td>{t.description}{t.transaction_type === "adjustment" && <span className="block text-xs text-muted">Adjustment{t.reason ? `: ${t.reason}` : ""}</span>}</td><td className="font-code">{t.amount > 0 ? "+" : ""}{t.amount}</td></tr>
            ))}</tbody>
          </table>
        </div>
        <Pagination page={page} pageSize={PAGE} total={tx.count ?? 0} basePath="/admin/xp" params={{ type: sp.type }} />
      </section>
    </>
  );
}
