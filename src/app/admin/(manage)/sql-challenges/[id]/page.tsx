import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { BlockEditor } from "@/components/admin/block-editor";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { Crumbs } from "@/components/admin/crumbs";
import { ReorderList } from "@/components/admin/reorder-list";
import { ChallengeForm, HintForm, ValidationForm } from "@/components/admin/sql-forms";
import { StatusControls } from "@/components/admin/status-controls";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { lessonOptions } from "@/server/admin/curriculum";
import { getChallengeAdmin } from "@/server/admin/sql";
import { deleteHintAction } from "@/server/admin/sql-actions";

export const metadata: Metadata = { title: "SQL challenge" };

export default async function AdminChallengePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getChallengeAdmin(id).catch(() => null);
  if (!data) notFound();
  const { challenge: c, solution, hints, attempts, problems } = data;
  const supabase = await createClient();
  const [lessons, datasets, siblings] = await Promise.all([
    lessonOptions(),
    supabase.from("sql_datasets").select("id, name, version, status").order("slug").order("version"),
    c.lesson_id ? supabase.from("exercises").select("id, title, status").eq("lesson_id", c.lesson_id).order("sort_order") : Promise.resolve({ data: [] }),
  ]);
  return (
    <>
      <Crumbs items={[{ href: "/admin/sql-challenges", label: "SQL challenges" }, { label: c.title }]} />
      <PageHeader title={c.title} description={`${attempts} learner attempt${attempts === 1 ? "" : "s"}.`}
        actions={c.lesson_id ? <Link className="btn btn--ghost" href={`/admin/lessons/${c.lesson_id}`}>Open lesson</Link> : null} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 content-start gap-6">
          <section className="card" aria-labelledby="d"><h2 id="d" className="mb-4 text-xl">Details</h2>
            <ChallengeForm c={c} lessons={lessons} datasets={(datasets.data ?? []).filter((d) => d.status === "published" || d.id === c.dataset_id).map((d) => ({ value: d.id, label: `${d.name} v${d.version}` }))} /></section>
          <section className="card grid gap-3" aria-labelledby="ins"><h2 id="ins" className="text-xl">Instructions</h2>
            <BlockEditor target="exercise" id={c.id} updatedAt={c.updated_at} initial={c.instructions} datasets={[]} allowed={["paragraph", "list", "callout", "code", "table", "key_terms", "heading"]} /></section>
          <section className="card grid gap-3" aria-labelledby="val"><h2 id="val" className="text-xl">Protected validation</h2>
            <p className="text-sm text-muted">{solution ? `Last saved ${formatDate(solution.updated_at)}. ${Array.isArray(solution.expected_rows) ? (solution.expected_rows as unknown[]).length : 0} expected rows.` : "Not configured yet: the challenge can't be published until the model query has been tested and saved."}</p>
            <ValidationForm exerciseId={c.id} s={solution} />
          </section>
          <section className="card grid gap-3" aria-labelledby="hints"><h2 id="hints" className="text-xl">Hints</h2>
            <p className="text-xs text-muted">Learners reveal hints one at a time, in this order.</p>
            <ReorderList table="exercise_hints" caption="Hint order" empty="No hints yet." items={hints.map((h, i) => ({ id: h.id, label: `${i + 1}. ${h.hint_text.slice(0, 90)}` }))} />
            {hints.map((h, i) => (
              <details key={h.id} className="rounded-[var(--radius-sm)] border border-line p-3">
                <summary className="cursor-pointer text-sm">Edit hint {i + 1}</summary>
                <div className="mt-3 grid gap-2"><HintForm exerciseId={c.id} hint={h} />
                  <ConfirmAction action={deleteHintAction} values={{ id: h.id }} label="Delete hint" tone="danger" title={`Delete hint ${i + 1}?`} consequence="Learners won't see this hint any more." /></div>
              </details>
            ))}
            <HintForm exerciseId={c.id} />
          </section>
          {(siblings.data ?? []).length > 1 && (
            <section className="card grid gap-3" aria-labelledby="order"><h2 id="order" className="text-xl">Challenge order in this lesson</h2>
              <ReorderList table="exercises" caption="Challenges in the lesson" items={(siblings.data ?? []).map((s) => ({ id: s.id, label: s.title, href: `/admin/sql-challenges/${s.id}`, status: s.status }))} /></section>
          )}
        </div>
        <StatusControls entity="exercise" id={c.id} status={c.status} label={c.title} problems={problems} historyCount={attempts}
          dependants={[`${attempts} learner attempt${attempts === 1 ? "" : "s"}`]} />
      </div>
    </>
  );
}
