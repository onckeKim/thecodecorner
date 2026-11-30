import type { Metadata } from "next";

import { SqlPlayground } from "@/components/sql/sql-playground";
import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { requireOnboardedViewer } from "@/server/auth/session";
import { listDatasets } from "@/server/sql/service";

export const metadata: Metadata = { title: "SQL Playground" };

export default async function SqlPlaygroundPage() {
  const viewer = await requireOnboardedViewer();
  const datasets = await listDatasets();
  return (
    <div className="site-container py-12" data-topic="sql">
      <PageHeader
        eyebrow="Practice"
        title="SQL Playground"
        description="Explore the training datasets with your own queries. Everything runs in a private, read-only copy of the data in your browser."
      />
      {datasets.length ? (
        <SqlPlayground datasets={datasets} userId={viewer.id} />
      ) : (
        <Callout variant="hint" title="No datasets yet.">The practice datasets haven’t been published yet.</Callout>
      )}
      <Callout variant="hint" title="About this SQL." className="mt-10">
        The playground uses SQLite. Core SQL (SELECT, WHERE, ORDER BY, GROUP BY, HAVING, CASE, JOIN, subqueries) works as in
        PostgreSQL, SQL Server and MySQL. Differences to know: dates are stored as YYYY-MM-DD text, SQL Server uses TOP instead
        of LIMIT, and some functions have other names (e.g. SQLite’s strftime() vs. PostgreSQL’s to_char()). Only one SELECT
        statement runs at a time, results show up to 200 rows, and queries stop after 5 seconds. All data is synthetic.
      </Callout>
    </div>
  );
}
