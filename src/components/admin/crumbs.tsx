import Link from "next/link";

/** Small breadcrumb trail for admin detail pages. */
export function Crumbs({ items }: { items: { href?: string; label: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-3 text-sm">
      <ol className="m-0 flex list-none flex-wrap gap-1 p-0 text-muted">
        {items.map((it, i) => (
          <li key={i} className="flex gap-1">
            {i > 0 && <span aria-hidden="true">›</span>}
            {it.href ? <Link className="link" href={it.href}>{it.label}</Link> : <span aria-current="page">{it.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}
