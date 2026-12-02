import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/admin/status-badge";
import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { listDatasetsAdmin } from "@/server/admin/sql";

export const metadata: Metadata = { title: "Datasets" };

type Schema = { tables?: { name: string; row_count?: number; columns: { name: string; type: string; primary_key?: boolean; references?: string }[] }[] };

/**
 * Training datasets (read-only here). New datasets and new versions are added through the
 * controlled build (scripts/build-sql-content.mjs) so no uploaded database file is ever run.
 * A version used by published challenges can't be changed or withdrawn (database guard).
 */
export default async function AdminDatasetsPage() {
  const datasets = await listDatasetsAdmin();
  return (
    <>
      <PageHeader eyebrow="Activities" title="Training datasets" description="Synthetic SQLite datasets used by SQL challenges and practice blocks. Each version is immutable once challenges depend on it." />
      <Callout variant="hint" className="mb-6">
        To add a dataset or a new version, extend <code className="inline">scripts/build-sql-content.mjs</code>, run <code className="inline">npm run content:sql</code> and deploy: the build generates the
        data, the checksum and the registration. Uploading arbitrary database files isn&rsquo;t supported, so no untrusted database is ever executed.
      </Callout>
      <div className="grid gap-6">
        {datasets.map((d) => {
          const schema = d.schema as Schema;
          return (
            <section key={d.id} className="card grid gap-3" aria-labelledby={`ds-${d.id}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id={`ds-${d.id}`} className="text-xl">{d.name} <span className="font-code text-sm text-subtle">{d.slug} · v{d.version}</span></h2>
                <StatusBadge status={d.status} />
              </div>
              {d.description && <p className="text-sm text-muted">{d.description}</p>}
              <p className="font-code text-xs text-subtle break-all">Dialect: {d.dialect} · Asset: {d.asset_path} · Checksum: {d.checksum.slice(0, 16)}… · {d.bundled ? (d.bundledMatches ? "bundled copy matches" : "bundled copy DIFFERS") : "not bundled with this app version"}</p>
              <details><summary className="cursor-pointer text-sm">Tables ({schema.tables?.length ?? 0})</summary>
                <ul className="mt-2 grid gap-1 text-sm">{(schema.tables ?? []).map((t) => <li key={t.name}><b>{t.name}</b> <span className="text-muted">({t.row_count ?? "?"} rows): {t.columns.map((c) => `${c.name}${c.primary_key ? " PK" : ""}${c.references ? ` → ${c.references}` : ""}`).join(", ")}</span></li>)}</ul>
              </details>
              <div className="text-sm">
                <p className="text-muted">Used by {d.challenges.length} SQL challenge{d.challenges.length === 1 ? "" : "s"} ({d.challenges.filter((c) => c.status === "published").length} published) and {d.practiceLessons.length} practice block{d.practiceLessons.length === 1 ? "" : "s"}.</p>
                {d.challenges.length > 0 && <ul className="m-0 list-disc pl-5">{d.challenges.map((c) => <li key={c.id}><Link className="link" href={`/admin/sql-challenges/${c.id}`}>{c.title}</Link> <span className="text-muted">({c.status})</span></li>)}</ul>}
                {d.practiceLessons.length > 0 && <p className="mt-1 text-muted">Practice in: {d.practiceLessons.map((l) => l.title).join(", ")}</p>}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
