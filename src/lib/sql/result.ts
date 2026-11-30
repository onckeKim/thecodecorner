import type { Cell } from "./compare.ts";

/** Converts raw SQLite values into the cells used for display and comparison. */
export function toCell(value: unknown, maxChars: number = Infinity): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "bigint") return Number(value);
  if (value instanceof Uint8Array) return `[binary data, ${value.length} bytes]`;
  const s = String(value);
  return s.length > maxChars ? `${s.slice(0, maxChars)}…` : s;
}

export type ExecSuccess = { ok: true; columns: string[]; rows: Cell[][]; truncated: boolean; durationMs: number };
export type ExecFailure = { ok: false; kind: "error" | "timeout" | "unavailable"; message: string };
export type ExecResult = ExecSuccess | ExecFailure;
