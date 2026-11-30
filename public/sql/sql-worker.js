/*
 * The Code Corner SQL practice worker (runs off the main thread).
 *
 * Loads the pinned sql.js engine and one approved training dataset into an in-memory
 * SQLite database that exists only in this worker. Nothing here can reach the platform's
 * database. The page terminates and recreates this worker on timeout, cancel or reset.
 * The statement policy is checked on the page before any query is sent here.
 */
/* global initSqlJs */
importScripts("/sql/sql-wasm.js");

let db = null;
let SQL = null;

async function load(datasetUrl) {
  if (!SQL) SQL = await initSqlJs({ locateFile: (f) => "/sql/" + f });
  const res = await fetch(datasetUrl, { credentials: "same-origin" });
  if (!res.ok) throw new Error("dataset");
  const text = await res.text();
  if (db) db.close();
  db = new SQL.Database();
  db.exec(text);
  db.exec("PRAGMA query_only = ON; PRAGMA trusted_schema = OFF; PRAGMA hard_heap_limit = 67108864;");
}

function clip(v, max) {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : String(v);
  if (v instanceof Uint8Array) return "[binary data, " + v.length + " bytes]";
  const s = String(v);
  return s.length > max ? s.slice(0, max) + "…" : s;
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  try {
    if (msg.type === "load") {
      await load(msg.datasetUrl);
      self.postMessage({ id: msg.id, ok: true });
      return;
    }
    if (msg.type === "run") {
      if (!db) throw new Error("not loaded");
      const started = performance.now();
      const stmt = db.prepare(msg.sql);
      const columns = stmt.getColumnNames();
      const rows = [];
      let truncated = false;
      try {
        while (stmt.step()) {
          if (rows.length >= msg.maxRows) { truncated = true; break; }
          rows.push(stmt.get().map((v) => clip(v, msg.maxCellChars)));
        }
      } finally {
        stmt.free();
      }
      self.postMessage({ id: msg.id, ok: true, columns, rows, truncated, durationMs: Math.round(performance.now() - started) });
    }
  } catch (e) {
    self.postMessage({ id: msg.id, ok: false, kind: msg.type === "load" ? "unavailable" : "error", message: String((e && e.message) || e) });
  }
};
