"use client";

import { useState } from "react";

import type { DatasetInfo } from "@/lib/sql/types";

import { SqlWorkbench } from "./sql-workbench";

const STARTERS: Record<string, string> = {
  "ubuntu-logistics": "-- Ubuntu Logistics: try changing the columns or adding a WHERE clause\nSELECT shipment_id, origin, destination, status, revenue\nFROM shipments\nORDER BY shipment_date\nLIMIT 20;",
  "mzansi-retail": "-- Mzansi Retail: which product categories sell the most?\nSELECT p.category, SUM(i.quantity) AS units_sold\nFROM sale_items AS i\nJOIN products AS p ON p.product_id = i.product_id\nGROUP BY p.category\nORDER BY units_sold DESC;",
};

/** Free practice on any published dataset. Nothing here is graded or saved to your account. */
export function SqlPlayground({ datasets, userId }: { datasets: DatasetInfo[]; userId: string }) {
  const [slug, setSlug] = useState(datasets[0]?.slug ?? "");
  const dataset = datasets.find((d) => d.slug === slug) ?? datasets[0];
  if (!dataset) return null;
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="field">
          <label htmlFor="dataset">Dataset</label>
          <select id="dataset" className="input !min-h-0 !py-2" value={dataset.slug} onChange={(e) => setSlug(e.target.value)}>
            {datasets.map((d) => (
              <option key={d.slug} value={d.slug}>{d.name} (v{d.version})</option>
            ))}
          </select>
        </div>
        <p className="m-0 max-w-[60ch] text-sm text-muted">{dataset.description}</p>
      </div>
      <SqlWorkbench
        key={dataset.slug}
        dataset={dataset}
        starterSql={STARTERS[dataset.slug] ?? `SELECT *\nFROM ${dataset.schema.tables[0]?.name ?? "table_name"}\nLIMIT 10;`}
        draftKey={`tcc:playground:${userId}:${dataset.slug}`}
      />
    </div>
  );
}
