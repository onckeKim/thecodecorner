"use client";

import { InlineText } from "@/components/curriculum/inline-text";
import type { DatasetInfo } from "@/lib/sql/types";

import { SqlWorkbench } from "./sql-workbench";

/** Lesson-embedded practice (content block "sql_practice"). Practice only: never graded. */
export function SqlPractice({ dataset, title, instructions, starterSql, draftKey }: { dataset: DatasetInfo; title?: string; instructions?: string; starterSql: string; draftKey?: string }) {
  return (
    <section className="card grid gap-4" aria-label={title ?? "SQL practice"} data-topic="sql">
      <div className="flex flex-wrap items-center gap-2">
        <span className="tag tag--topic">SQL practice</span>
        <span className="font-code text-xs text-subtle">{dataset.name} · not graded</span>
      </div>
      {title && <h3 className="m-0 text-base">{title}</h3>}
      {instructions && <p className="m-0 text-sm text-muted"><InlineText text={instructions} /></p>}
      <SqlWorkbench dataset={dataset} starterSql={starterSql} draftKey={draftKey} compact editorLabel="Practice query" />
    </section>
  );
}
