"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { reorderAction } from "@/server/admin/common-actions";
import type { ReorderTable } from "@/server/admin/common";

import { StatusBadge } from "./status-badge";

export type ReorderItem = { id: string; label: string; href?: string; meta?: string; status?: string };

/**
 * Ordered list with keyboard-accessible Move up / Move down buttons. Each move saves the
 * whole order in one request (admin_reorder renumbers 10, 20, 30… and writes one audit entry).
 */
export function ReorderList({ table, items, caption, empty }: { table: ReorderTable; items: ReorderItem[]; caption: string; empty?: string }) {
  const [order, setOrder] = useState(items);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!order.length) return <p className="text-sm text-muted">{empty ?? "Nothing here yet."}</p>;

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setOrder(next);
    start(async () => {
      const r = await reorderAction(table, next.map((x) => x.id));
      setMessage(r.status === "success" ? `Moved “${next[j]!.label}”.` : r.message ?? "Couldn't save the order.");
      if (r.status !== "success") setOrder(order);
      router.refresh();
    });
  };

  return (
    <div className="grid gap-2">
      <ol className="m-0 grid list-none gap-2 p-0" aria-label={caption}>
        {order.map((item, i) => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-line bg-surface px-3 py-2">
            <span className="flex min-w-0 items-center gap-2">
              <span className="font-code text-xs text-subtle">{i + 1}</span>
              {item.href ? <Link className="link truncate" href={item.href}>{item.label}</Link> : <span className="truncate">{item.label}</span>}
              {item.status && <StatusBadge status={item.status} />}
              {item.meta && <span className="text-xs text-muted">{item.meta}</span>}
            </span>
            <span className="flex gap-1">
              <button type="button" className="btn btn--ghost btn--sm" disabled={pending || i === 0} onClick={() => move(i, -1)} aria-label={`Move ${item.label} up`}>↑</button>
              <button type="button" className="btn btn--ghost btn--sm" disabled={pending || i === order.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${item.label} down`}>↓</button>
            </span>
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted" role="status" aria-live="polite">{pending ? "Saving order…" : message}</p>
    </div>
  );
}
