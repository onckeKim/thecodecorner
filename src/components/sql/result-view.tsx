import { Callout } from "@/components/ui/callout";
import type { Cell } from "@/lib/sql/compare";
import { SQL_LIMITS } from "@/lib/sql/policy";

export type ResultState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "success"; columns: string[]; rows: Cell[][]; truncated: boolean; durationMs: number }
  | { status: "error"; title: string; message: string };

/** Query results (design: .table-wrap + table.data). NULL is shown distinctly from text. */
export function ResultView({ state, emptyHint = "Run a query to see its result here." }: { state: ResultState; emptyHint?: string }) {
  if (state.status === "idle") return <p className="m-0 text-sm text-muted">{emptyHint}</p>;
  if (state.status === "running") return <p className="m-0 text-sm text-muted" aria-busy="true">Running query…</p>;
  if (state.status === "error") {
    return (
      <Callout variant="error" title={`${state.title}.`} role="alert">
        {state.message}
      </Callout>
    );
  }
  const { columns, rows, truncated, durationMs } = state;
  return (
    <div className="grid gap-2">
      <p className="m-0 font-code text-xs text-subtle">
        {rows.length === 0
          ? "The query ran successfully but returned no rows."
          : truncated
            ? `Showing the first ${SQL_LIMITS.maxDisplayRows} rows. The full result has more rows; add LIMIT or a WHERE clause to narrow it.`
            : `${rows.length} row${rows.length === 1 ? "" : "s"}`}
        {" · "}
        {columns.length} column{columns.length === 1 ? "" : "s"} · {durationMs} ms
      </p>
      {columns.length > 0 && (
        <div className="table-wrap max-h-[420px] overflow-y-auto" tabIndex={0} role="region" aria-label="Query result">
          <table className="data">
            <thead className="sticky top-0">
              <tr>{columns.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {r.map((v, j) => (
                    <td key={j} className={typeof v === "number" ? "text-right" : undefined}>
                      {v === null ? <span className="text-subtle italic">NULL</span> : String(v)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
