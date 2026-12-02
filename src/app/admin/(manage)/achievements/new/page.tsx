import type { Metadata } from "next";

import { Crumbs } from "@/components/admin/crumbs";
import { AchievementForm } from "@/components/admin/reward-forms";
import { PageHeader } from "@/components/ui/page-header";
import { achievementScopes } from "@/server/admin/reward-queries";

export const metadata: Metadata = { title: "New achievement" };

export default async function NewAchievementPage() {
  return (
    <>
      <Crumbs items={[{ href: "/admin/achievements", label: "Achievements" }, { label: "New" }]} />
      <PageHeader title="New achievement" />
      <div className="card"><AchievementForm scopes={await achievementScopes()} /></div>
    </>
  );
}
