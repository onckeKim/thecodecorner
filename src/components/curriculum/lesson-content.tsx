import { Callout } from "@/components/ui/callout";
import { parseContent, videoEmbed, type ContentBlock } from "@/lib/content/blocks";
import { SqlPractice } from "@/components/sql/sql-practice";
import type { DatasetInfo } from "@/lib/sql/types";
import type { LessonResource } from "@/types/domain";

import { CodeBlock } from "./code-block";
import { ExternalLink } from "./external-link";
import { InlineText } from "./inline-text";
import { ResourceList } from "./resource-list";

type BlockContext = { resources: LessonResource[]; datasets: DatasetInfo[]; draftScope?: string };

function Block({ block, resources, datasets, draftScope }: { block: ContentBlock } & BlockContext) {
  switch (block.type) {
    case "heading":
      return block.level === 3 ? <h3><InlineText text={block.text} /></h3> : <h2><InlineText text={block.text} /></h2>;
    case "paragraph":
      return <p><InlineText text={block.text} /></p>;
    case "list": {
      const items = block.items.map((item, i) => <li key={i}><InlineText text={item} /></li>);
      return block.style === "number" ? <ol>{items}</ol> : <ul>{items}</ul>;
    }
    case "callout":
      return (
        <Callout variant={block.variant} title={block.title}>
          <InlineText text={block.text} />
        </Callout>
      );
    case "code":
      return <CodeBlock code={block.code} language={block.language} filename={block.filename} />;
    case "table":
      return (
        <figure className="m-0 grid gap-2">
          <div className="table-wrap" tabIndex={0}>
            <table className="data">
              <thead>
                <tr>{block.columns.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr>
              </thead>
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r}>{row.map((cell, c) => <td key={c}><InlineText text={cell} /></td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
          {block.caption && <figcaption className="font-code text-xs text-subtle">{block.caption}</figcaption>}
        </figure>
      );
    case "key_terms":
      return (
        <dl className="grid gap-3 sm:grid-cols-2">
          {block.items.map((item, i) => (
            <div key={i} className="card p-4">
              <dt className="font-display font-semibold">{item.term}</dt>
              <dd className="m-0 mt-1 text-sm text-muted"><InlineText text={item.definition} /></dd>
            </div>
          ))}
        </dl>
      );
    case "example":
      return (
        <section className="card grid gap-3" aria-label={`Example: ${block.title}`}>
          <span className="font-code text-xs uppercase tracking-wide text-accent">Example</span>
          <h3 className="m-0 text-base">{block.title}</h3>
          {block.text && <p className="m-0 text-muted"><InlineText text={block.text} /></p>}
          {block.code && <CodeBlock code={block.code.code} language={block.code.language} />}
        </section>
      );
    case "image":
      return (
        <figure className="m-0 grid gap-2">
          {/* Stored https URL with required alt text; next/image would need every host allowlisted. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={block.src} alt={block.alt} loading="lazy" referrerPolicy="no-referrer" className="h-auto max-w-full rounded-[var(--radius)] border border-line" />
          {block.caption && <figcaption className="font-code text-xs text-subtle">{block.caption}</figcaption>}
        </figure>
      );
    case "video": {
      const embed = videoEmbed(block.url);
      if (!embed) {
        // Not an allowlisted provider: never embedded, offered as an external link instead.
        return (
          <Callout variant="hint" title="Video.">
            <ExternalLink href={block.url}>{block.title}</ExternalLink>
          </Callout>
        );
      }
      return (
        <figure className="m-0 grid gap-2">
          <div className="relative aspect-video overflow-hidden rounded-[var(--radius)] border border-line bg-page-alt">
            <iframe
              src={embed.src}
              title={block.title}
              className="absolute inset-0 size-full"
              loading="lazy"
              allow="encrypted-media; picture-in-picture; fullscreen"
              referrerPolicy="strict-origin-when-cross-origin"
              sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
            />
          </div>
          <figcaption className="font-code text-xs text-subtle">{block.title}</figcaption>
          {block.transcript && (
            <details className="text-sm">
              <summary className="cursor-pointer font-semibold">Transcript</summary>
              <p className="mt-2 whitespace-pre-line text-muted">{block.transcript}</p>
            </details>
          )}
        </figure>
      );
    }
    case "link":
      return (
        <div className="card grid gap-1 p-4">
          <ExternalLink href={block.url} className="link font-medium">{block.title}</ExternalLink>
          {block.description && <p className="m-0 text-sm text-muted">{block.description}</p>}
          <span className="font-code text-xs text-subtle">{new URL(block.url).hostname}</span>
        </div>
      );
    case "resources":
      return <ResourceList resources={resources} title={block.title} />;
    case "sql_practice": {
      const dataset = datasets.find((d) => d.slug === block.dataset);
      if (!dataset) {
        return <Callout variant="hint" title="Practice unavailable.">This SQL practice activity’s dataset isn’t available right now.</Callout>;
      }
      return (
        <SqlPractice
          dataset={dataset}
          title={block.title}
          instructions={block.instructions}
          starterSql={block.starter_sql}
          draftKey={draftScope ? `tcc:practice:${draftScope}:${block.dataset}:${block.starter_sql.length}` : undefined}
        />
      );
    }
  }
}

/**
 * Renders validated lesson blocks. Invalid blocks are skipped and reported once.
 * Resources appear where a "resources" block is placed, or at the end if there is none.
 */
export function LessonContent({
  content,
  resources = [],
  datasets = [],
  draftScope,
}: {
  content: unknown;
  resources?: LessonResource[];
  /** Datasets referenced by sql_practice blocks. */
  datasets?: DatasetInfo[];
  /** Per-learner scope for practice drafts (e.g. user id + lesson id). */
  draftScope?: string;
}) {
  const { blocks, invalidCount } = parseContent(content);
  if (!blocks.length) {
    return (
      <Callout variant="hint" title="Content coming soon." role="status">
        This lesson doesn’t have any content yet, so it can’t be completed. Please check back later.
      </Callout>
    );
  }
  const placed = blocks.some((b) => b.type === "resources");
  return (
    <div className="prose-lesson">
      {blocks.map((block, i) => <Block key={i} block={block} resources={resources} datasets={datasets} draftScope={draftScope} />)}
      {!placed && <ResourceList resources={resources} />}
      {invalidCount > 0 && (
        <Callout variant="error" title="Some content couldn’t be displayed.">
          {invalidCount} block{invalidCount === 1 ? "" : "s"} in this lesson didn’t pass validation and {invalidCount === 1 ? "was" : "were"} skipped.
        </Callout>
      )}
    </div>
  );
}
