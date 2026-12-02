import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Crumbs } from "@/components/admin/crumbs";
import { AchievementForm } from "@/components/admin/reward-forms";
import { StatusControls } from "@/components/admin/status-controls";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { achievementScopes } from "@/server/admin/reward-queries";

export const metadata: Metadata = { title: "Achievement" };

export default async function AdminAchievementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: a } = await supabase.from("achievements").select("id, slug, title, description, icon, category, badge_reference, criteria, status, updated_at").eq("id", id).maybeSingle();
  if (!a) notFound();
  const awarded = (await supabase.from("user_achievements").select("user_id", { count: "exact", head: true }).eq("achievement_id", id).is("revoked_at", null)).count ?? 0;
  return (
    <>
      <Crumbs items={[{ href: "/admin/achievements", label: "Achievements" }, { label: a.title }]} />
      <PageHeader title={`${a.icon ?? ""} ${a.title}`} description={`${awarded} learner${awarded === 1 ? "" : "s"} hold this badge.`} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="card"><AchievementForm a={{ ...a, criteria: a.criteria as Record<string, unknown> }} scopes={await achievementScopes()} /></div>
        <StatusControls entity="achievement" id={a.id} status={a.status} label={a.title} historyCount={awarded} dependants={[`${awarded} learner${awarded === 1 ? "" : "s"} hold it (they keep it if it's archived)`]} />
      </div>
    </>
  );
}
