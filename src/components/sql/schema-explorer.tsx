"use client";

import type { DatasetSchema } from "@/lib/sql/types";

/**
 * Learner-facing schema of the training dataset: tables, columns, types, keys and
 * relationships. Only approved training tables are listed (never system tables).
 */
export function SchemaExplorer({
  schema,
  datasetName,
  onPreview,
  disabled,
}: {
  schema: DatasetSchema;
  datasetName: string;
  onPreview?: (table: string) => void;
  disabled?: boolean;
}) {
  return (
    <section aria-label={`${datasetName} schema`} className="grid gap-2">
      <h3 className="m-0 text-sm">Tables</h3>
      {schema.tables.map((t, i) => (
        <details key={t.name} className="card p-3" open={i === 0}>
          <summary className="cursor-pointer font-code text-sm font-semibold">
            {t.name}
            {t.row_count != null && <span className="font-normal text-subtle"> · {t.row_count} rows</span>}
          </summary>
          {t.description && <p className="mt-2 mb-2 text-xs text-muted">{t.description}</p>}
          <ul className="m-0 grid list-none gap-1 p-0 font-code text-xs">
            {t.columns.map((c) => (
              <li key={c.name} className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-semibold text-ink">{c.name}</span>
                <span className="text-subtle">{c.type}</span>
                {c.primary_key && <span className="tag !py-0 !text-[0.65rem]">PK</span>}
                {c.references && <span className="text-subtle">→ {c.references}</span>}
                {c.note && <span className="w-full text-subtle">{c.note}</span>}
              </li>
            ))}
          </ul>
          {onPreview && (
            <button type="button" className="btn btn--ghost btn--sm mt-3" onClick={() => onPreview(t.name)} disabled={disabled}>
              Preview 5 rows<span className="sr-only"> of {t.name}</span>
            </button>
          )}
        </details>
      ))}
    </section>
  );
}
