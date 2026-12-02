import type { Metadata } from "next";

import { Crumbs } from "@/components/admin/crumbs";
import { ChallengeForm } from "@/components/admin/sql-forms";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { lessonOptions } from "@/server/admin/curriculum";

export const metadata: Metadata = { title: "New SQL challenge" };

export default async function NewChallengePage({ searchParams }: { searchParams: Promise<{ lesson?: string }> }) {
  const { lesson } = await searchParams;
  const supabase = await createClient();
  const datasets = (await supabase.from("sql_datasets").select("id, name, version, status").order("slug").order("version")).data ?? [];
  return (
    <>
      <Crumbs items={[{ href: "/admin/sql-challenges", label: "SQL challenges" }, { label: "New" }]} />
      <PageHeader title="New SQL challenge" description="Create it, write the instructions, then test and save the protected model query before publishing." />
      <div className="card"><ChallengeForm lessons={await lessonOptions()} datasets={datasets.filter((d) => d.status === "published").map((d) => ({ value: d.id, label: `${d.name} v${d.version}` }))} defaultLesson={lesson} /></div>
    </>
  );
}
