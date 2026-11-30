"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { BrowserSqlEngine, type EngineStatus } from "@/lib/sql/browser-engine";
import { friendlySqlError, TIMEOUT_ERROR, UNAVAILABLE_ERROR } from "@/lib/sql/errors";
import type { DatasetInfo } from "@/lib/sql/types";

import { ResultView, type ResultState } from "./result-view";
import { SchemaExplorer } from "./schema-explorer";
import { SqlEditor } from "./sql-editor";

export type WorkbenchSubmit = {
  label: string;
  pending: boolean;
  onSubmit: (sql: string) => void;
};

type Props = {
  dataset: DatasetInfo;
  starterSql: string;
  /** Restore this SQL instead of the starter (e.g. the latest attempt). */
  initialSql?: string;
  /** localStorage key for the draft (per learner + activity). Never used as evidence of completion. */
  draftKey?: string;
  /** Challenge mode: a separate, trusted "Submit" action next to "Run query". */
  submit?: WorkbenchSubmit;
  editorLabel?: string;
  compact?: boolean;
  /** Extra content under the result (e.g. challenge feedback). */
  children?: React.ReactNode;
};

const readDraft = (key?: string) => {
  if (!key) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

/**
 * Editor + Run/Cancel/Reset + schema + results, running in the browser SQL engine.
 * "Run query" is practice only: it never completes anything. Challenge completion comes
 * only from the server-side "Submit" action.
 */
export function SqlWorkbench({ dataset, starterSql, initialSql, draftKey, submit, editorLabel, compact, children }: Props) {
  const engineRef = useRef<BrowserSqlEngine | null>(null);
  const [status, setStatus] = useState<EngineStatus>("idle");
  const [sql, setSql] = useState(initialSql ?? starterSql);
  const [result, setResult] = useState<ResultState>({ status: "idle" });
  const [announce, setAnnounce] = useState("");
  const restored = useRef(false);

  // Engine lifecycle: one worker per workbench, loaded with this dataset.
  useEffect(() => {
    const engine = new BrowserSqlEngine(dataset.assetPath);
    engine.onStatus = setStatus;
    engineRef.current = engine;
    void engine.load();
    return () => engine.dispose();
  }, [dataset.assetPath]);

  // Restore an unsaved draft once (client only).
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const draft = readDraft(draftKey);
    // localStorage only exists in the browser, so the draft is applied after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (draft && draft !== sql) setSql(draft);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  useEffect(() => {
    if (!draftKey) return;
    const t = setTimeout(() => {
      try {
        window.localStorage.setItem(draftKey, sql);
      } catch {
        /* storage unavailable: the draft just isn't kept */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [draftKey, sql]);

  const execute = useCallback(async (query: string) => {
    const engine = engineRef.current;
    if (!engine) return;
    setResult({ status: "running" });
    setAnnounce("Running query.");
    const r = await engine.run(query);
    if (r.ok) {
      setResult({ status: "success", columns: r.columns, rows: r.rows, truncated: r.truncated, durationMs: r.durationMs });
      setAnnounce(r.rows.length ? `Query returned ${r.rows.length}${r.truncated ? " or more" : ""} rows.` : "Query returned no rows.");
      return;
    }
    const err =
      r.kind === "policy" ? { title: "Query not allowed", message: r.message }
      : r.kind === "timeout" ? TIMEOUT_ERROR
      : r.kind === "cancelled" ? { title: "Query cancelled", message: "The query was stopped. Your SQL is still in the editor." }
      : r.kind === "unavailable" ? UNAVAILABLE_ERROR
      : friendlySqlError(r.message);
    setResult({ status: "error", title: err.title, message: err.message });
    setAnnounce(`${err.title}.`);
  }, []);

  const run = () => void execute(sql);
  const reset = () => {
    if (sql !== starterSql && sql.trim() && !window.confirm("Replace your query with the starter query?")) return;
    setSql(starterSql);
    setResult({ status: "idle" });
  };
  const resetDataset = async () => {
    setResult({ status: "idle" });
    await engineRef.current?.reset();
    setAnnounce("Dataset reloaded.");
  };

  const running = status === "running";
  const busy = running || status === "loading";

  return (
    <div className={compact ? "grid gap-4" : "grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start [&>*]:min-w-0"}>
      <div className="grid gap-4">
        <SqlEditor value={sql} onChange={setSql} onRun={run} label={editorLabel} rows={compact ? 6 : 9} />
        <div className="flex flex-wrap items-center gap-2">
          {running ? (
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => engineRef.current?.cancel()}>Cancel query</button>
          ) : (
            <button type="button" className={submit ? "btn btn--ghost btn--sm" : "btn btn--primary btn--sm"} onClick={run} disabled={busy || !!submit?.pending}>
              {status === "loading" ? "Loading dataset…" : "Run query"}
            </button>
          )}
          {submit && (
            <button type="button" className="btn btn--primary btn--sm" onClick={() => submit.onSubmit(sql)} disabled={submit.pending || running} aria-busy={submit.pending}>
              {submit.pending ? "Checking your query…" : submit.label}
            </button>
          )}
          <button type="button" className="btn btn--ghost btn--sm" onClick={reset} disabled={submit?.pending}>Reset query</button>
          <button type="button" className="link ml-auto text-xs" onClick={() => void resetDataset()} disabled={busy}>Reset dataset</button>
        </div>
        <p className="sr-only" aria-live="polite">{announce}</p>
        {status === "error" && result.status === "idle" ? (
          <ResultView state={{ status: "error", ...UNAVAILABLE_ERROR }} />
        ) : (
          <ResultView state={result} emptyHint={submit ? "Run your query to check the result, then submit it." : undefined} />
        )}
        {children}
      </div>
      {compact ? (
        <details className="card p-3">
          <summary className="cursor-pointer text-sm font-semibold">Schema: {dataset.name}</summary>
          <div className="mt-3">
            <SchemaExplorer schema={dataset.schema} datasetName={dataset.name} onPreview={(t) => void execute(`SELECT * FROM ${t} LIMIT 5`)} disabled={busy} />
          </div>
        </details>
      ) : (
        <aside className="grid gap-3 lg:sticky lg:top-24">
          <div>
            <h2 className="m-0 text-base">{dataset.name}</h2>
            <p className="mt-1 mb-0 text-xs text-muted">{dataset.description}</p>
          </div>
          <SchemaExplorer schema={dataset.schema} datasetName={dataset.name} onPreview={(t) => void execute(`SELECT * FROM ${t} LIMIT 5`)} disabled={busy} />
        </aside>
      )}
    </div>
  );
}
