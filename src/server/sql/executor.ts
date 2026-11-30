import { createRequire } from "node:module";
import { Worker } from "node:worker_threads";

import { SQL_LIMITS } from "../../lib/sql/policy.ts";
import { toCell, type ExecResult } from "../../lib/sql/result.ts";

/**
 * Trusted SQL execution for challenge grading.
 *
 * Every execution gets its own worker thread with its own sql.js (SQLite compiled to
 * WebAssembly) instance and a fresh in-memory copy of the training dataset. The worker
 * has no database credentials, no network client and no access to application data: the
 * only data it ever sees is the synthetic dataset passed in. It is terminated when the
 * query finishes or exceeds the timeout (WebAssembly execution is interruptible), so a
 * runaway query can't block the server. Callers must run checkSqlPolicy() first.
 * (Node-only: uses worker_threads, so it can never be bundled for the browser.)
 */

// The inline build embeds the .wasm binary, so only this one JS file is needed at runtime.
// It is resolved from the project root at runtime (not via a static require.resolve, which
// the bundler would rewrite); next.config.ts ships the file with the serverless functions.
const SQL_JS_ENTRY = ["sql.js", "dist", "sql-wasm-inline.js"].join("/");
let sqlJsPath: string | null = null;
function resolveSqlJs(): string {
  if (!sqlJsPath) sqlJsPath = createRequire(`${process.cwd()}/package.json`).resolve(SQL_JS_ENTRY);
  return sqlJsPath;
}

const WORKER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
const initSqlJs = require(workerData.sqlJsPath);
initSqlJs().then((SQL) => {
  const db = new SQL.Database();
  try {
    db.exec(workerData.datasetSql);
    // Defence in depth: refuse writes, limit memory, ignore schema-defined functions.
    db.exec("PRAGMA query_only = ON; PRAGMA trusted_schema = OFF; PRAGMA hard_heap_limit = 67108864;");
  } catch (e) {
    parentPort.postMessage({ ok: false, kind: "unavailable", message: "dataset" });
    return;
  }
  parentPort.postMessage({ ready: true });
  const started = performance.now();
  try {
    const stmt = db.prepare(workerData.query);
    const columns = stmt.getColumnNames();
    const rows = [];
    let truncated = false;
    while (stmt.step()) {
      if (rows.length >= workerData.maxRows) { truncated = true; break; }
      rows.push(stmt.get());
    }
    stmt.free();
    parentPort.postMessage({ ok: true, columns, rows, truncated, durationMs: Math.round(performance.now() - started) });
  } catch (e) {
    parentPort.postMessage({ ok: false, kind: "error", message: String((e && e.message) || e) });
  } finally {
    db.close();
  }
}, () => parentPort.postMessage({ ok: false, kind: "unavailable", message: "init" }));
`;

export function executeSandboxed(
  datasetSql: string,
  query: string,
  { timeoutMs = SQL_LIMITS.serverTimeoutMs, maxRows = SQL_LIMITS.maxGradingRows, startupMs = 5000 } = {},
): Promise<ExecResult> {
  let enginePath: string;
  try {
    enginePath = resolveSqlJs();
  } catch {
    return Promise.resolve({ ok: false, kind: "unavailable", message: "engine not found" });
  }
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const worker = new Worker(WORKER_SOURCE, {
      eval: true,
      workerData: { sqlJsPath: enginePath, datasetSql, query, maxRows },
      resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 32 },
      env: {}, // no environment variables (and so no secrets) inside the sandbox
    });
    const finish = (r: ExecResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      resolve(r);
    };
    // Engine start-up and dataset load get their own allowance; the query timeout starts after.
    timer = setTimeout(() => finish({ ok: false, kind: "unavailable", message: "startup" }), startupMs);
    worker.on("message", (m: (ExecResult & { ready?: undefined }) | { ready: true }) => {
      if ("ready" in m && m.ready) {
        clearTimeout(timer);
        timer = setTimeout(() => finish({ ok: false, kind: "timeout", message: "timeout" }), timeoutMs);
        return;
      }
      const r = m as ExecResult;
      finish(r.ok ? { ...r, rows: r.rows.map((row) => row.map((v: unknown) => toCell(v))) } : r);
    });
    worker.once("error", (e) => finish({ ok: false, kind: "unavailable", message: `worker: ${e instanceof Error ? e.message : String(e)}` }));
    worker.once("exit", () => finish({ ok: false, kind: "unavailable", message: "exit" }));
  });
}
