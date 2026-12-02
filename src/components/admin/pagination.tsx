import Link from "next/link";

/** Server-side pagination links that keep the current filters. */
export function Pagination({ page, pageSize, total, basePath, params }: { page: number; pageSize: number; total: number; basePath: string; params: Record<string, string | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return <p className="mt-3 text-xs text-muted">{total} {total === 1 ? "result" : "results"}</p>;
  const href = (p: number) => {
    const q = new URLSearchParams(Object.entries({ ...params, page: String(p) }).filter(([, v]) => v) as [string, string][]);
    return `${basePath}?${q}`;
  };
  return (
    <nav aria-label="Pages" className="mt-4 flex flex-wrap items-center gap-3 text-sm">
      {page > 1 ? <Link className="btn btn--ghost btn--sm" href={href(page - 1)}>← Previous</Link> : <span className="btn btn--ghost btn--sm opacity-50" aria-disabled="true">← Previous</span>}
      <span className="text-muted">Page {page} of {pages} · {total} results</span>
      {page < pages ? <Link className="btn btn--ghost btn--sm" href={href(page + 1)}>Next →</Link> : <span className="btn btn--ghost btn--sm opacity-50" aria-disabled="true">Next →</span>}
    </nav>
  );
}

export function pageFrom(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 && n < 100000 ? n : 1;
}
