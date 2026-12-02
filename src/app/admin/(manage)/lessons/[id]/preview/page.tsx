import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { LessonContent } from "@/components/curriculum/lesson-content";
import { Callout } from "@/components/ui/callout";
import { parseContent } from "@/lib/content/blocks";
import { getLessonDetail, getLessonResources } from "@/server/curriculum/service";
import { listDatasets } from "@/server/sql/service";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Lesson preview" };

/**
 * Draft preview with the learner renderer (LessonContent), for administrators only (this route
 * is inside the admin-only group). Previewing doesn't publish anything or record progress.
 */
export default async function LessonPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [detail, resources] = await Promise.all([getLessonDetail(id), getLessonResources(id)]);
  if (!detail) notFound();
  const supabase = await createClient();
  const { data: lesson } = await supabase.from("lessons").select("title, summary, status").eq("id", id).single();
  const parsed = parseContent(detail.content);
  const datasets = parsed.blocks.some((b) => b.type === "sql_practice") ? await listDatasets() : [];
  return (
    <div className="grid gap-6">
      <Callout variant="hint" title={`Preview (${lesson?.status ?? "draft"}).`}>
        This is how learners will see the lesson content. {lesson?.status !== "published" && "It isn't visible to learners until it's published."}{" "}
        <Link className="link" href={`/admin/lessons/${id}`}>Back to the editor</Link>
      </Callout>
      <article className="mx-auto grid w-full max-w-3xl gap-5">
        <header>
          <h1 className="text-[clamp(1.75rem,1.3rem+2vw,2.5rem)]">{lesson?.title}</h1>
          {lesson?.summary && <p className="text-muted">{lesson.summary}</p>}
        </header>
        <div className="grid gap-5">
          <LessonContent content={detail.content} resources={resources} datasets={datasets} />
        </div>
      </article>
    </div>
  );
}
