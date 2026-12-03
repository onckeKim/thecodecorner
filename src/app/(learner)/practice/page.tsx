import type { Metadata } from "next";

import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Practice" };

const TOOLS = [
  {
    title: "SQL Playground",
    body: "Write and run your own SQL against the Ubuntu Logistics and Mzansi Retail training datasets, with a schema explorer.",
    href: "/practice/sql",
    topic: "sql",
    icon: "SQL",
  },
  {
    title: "Knowledge checks",
    body: "Each course ends with a scored knowledge check. Find them in your roadmap, next to the lessons they cover.",
    href: "/learn/data-analyst",
    topic: "dax",
    icon: "?",
  },
] as const;

export default function PracticePage() {
  return (
    <div className="site-container py-12">
      <PageHeader eyebrow="Practice" title="Practice tools" description="Sharpen your skills between lessons." />
      <Callout variant="hint" title="Graded SQL challenges" className="mb-8">
        live in the SQL for Data Analysis lessons, where passing them counts towards your progress.
      </Callout>
      <div className="grid gap-5 md:grid-cols-2">
        {TOOLS.map((t) => (
          <a key={t.title} href={t.href} className="card card--hover topic-card" data-topic={t.topic}>
            <span className="icon-box" aria-hidden="true">{t.icon}</span>
            <h2 className="text-xl">{t.title}</h2>
            <p className="text-muted">{t.body}</p>
            <div className="topic-card__meta"><span>Open tool →</span></div>
          </a>
        ))}
      </div>
    </div>
  );
}
