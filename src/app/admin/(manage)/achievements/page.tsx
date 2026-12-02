import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/admin/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Achievements" };

const describe = (c: Record<string, unknown>) =>
  c.type === "event_count" ? `${c.threshold}× ${String(c.event).replace(/_/g, " ")}${c.project ? ` (${c.project})` : c.course ? ` (${c.course})` : c.path ? ` (${c.path})` : ""}`
  : c.type === "streak_days" ? `${c.threshold}-day streak` : `${c.threshold} active days in a week`;

export default async function AdminAchievementsPage() {
  const supabase = await createClient();
  const [a, awards] = await Promise.all([
    supabase.from("achievements").select("id, title, icon, category, status, criteria, sort_order").order("sort_order"),
    supabase.from("user_achievements").select("achievement_id, revoked_at"),
  ]);
  return (
    <>
      <PageHeader eyebrow="Rewards" title="Achievements" description="Badges are awarded automatically from completion records when their criteria are met. Award or revoke manually from a learner's record."
        actions={<Link className="btn btn--primary" href="/admin/achievements/new">New achievement</Link>} />
      {a.data?.length ? (
        <div className="table-wrap" tabIndex={0}>
          <table className="data"><caption className="sr-only">Achievements</caption>
            <thead><tr><th scope="col">Achievement</th><th scope="col">Category</th><th scope="col">Criteria</th><th scope="col">Awarded</th><th scope="col">Status</th></tr></thead>
            <tbody>{a.data.map((x) => (
              <tr key={x.id}>
                <td className="font-body font-medium"><span aria-hidden="true">{x.icon} </span><Link className="link" href={`/admin/achievements/${x.id}`}>{x.title}</Link></td>
                <td>{x.category}</td><td className="text-muted">{describe(x.criteria as Record<string, unknown>)}</td>
                <td>{(awards.data ?? []).filter((w) => w.achievement_id === x.id && !w.revoked_at).length}</td><td><StatusBadge status={x.status} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <EmptyState title="No achievements configured" />}
    </>
  );
}
