"use client";

import { checkSqlPolicy, SQL_LIMITS } from "./policy";
import type { ExecResult } from "./result";

/**
 * Browser SQL engine for the playground and "Run Query" (practice only, never grading).
 *
 * Wraps a dedicated Web Worker (public/sql/sql-worker.js). One query runs at a time; a
 * query that exceeds the timeout, or is cancelled, terminates the worker and a fresh one
 * is loaded with the dataset again, so the page never freezes.
 */
export type EngineStatus = "idle" | "loading" | "ready" | "running" | "error";
export type RunOutcome = ExecResult | { ok: false; kind: "policy"; message: string } | { ok: false; kind: "cancelled"; message: string };

type Pending = { id: number; resolve: (v: RunOutcome | { ok: true } | ExecResult) => void; timer?: ReturnType<typeof setTimeout> };

export class BrowserSqlEngine {
  private worker: Worker | null = null;
  private pending: Pending | null = null;
  private nextId = 1;
  private datasetUrl: string;
  private loading: Promise<boolean> | null = null;
  onStatus: (s: EngineStatus) => void = () => {};

  constructor(datasetUrl: string) {
    this.datasetUrl = datasetUrl;
  }

  /** Loads (or reloads) the dataset into a fresh worker. Resolves false if it couldn't start. */
  load(datasetUrl: string = this.datasetUrl): Promise<boolean> {
    this.datasetUrl = datasetUrl;
    this.kill();
    this.onStatus("loading");
    this.worker = new Worker("/sql/sql-worker.js");
    this.worker.onmessage = (e: MessageEvent) => {
      const p = this.pending;
      if (!p || e.data?.id !== p.id) return;
      clearTimeout(p.timer);
      this.pending = null;
      p.resolve(e.data);
    };
    this.worker.onerror = () => {
      const p = this.pending;
      this.pending = null;
      p?.resolve({ ok: false, kind: "unavailable", message: "worker" });
    };
    this.loading = this.send({ type: "load", datasetUrl }, 20000).then((r) => {
      const ok = (r as { ok: boolean }).ok;
      this.onStatus(ok ? "ready" : "error");
      return ok;
    });
    return this.loading;
  }

  async run(sql: string): Promise<RunOutcome> {
    const policy = checkSqlPolicy(sql);
    if (!policy.ok) return { ok: false, kind: "policy", message: policy.message };
    const loaded = this.worker && this.loading ? await this.loading : false;
    if (this.pending) return { ok: false, kind: "policy", message: "A query is already running. Wait for it to finish or cancel it." };
    if (!loaded) {
      if (!(await this.load())) return { ok: false, kind: "unavailable", message: "unavailable" };
    }
    this.onStatus("running");
    const result = (await this.send(
      { type: "run", sql: policy.sql, maxRows: SQL_LIMITS.maxDisplayRows, maxCellChars: SQL_LIMITS.maxCellChars },
      SQL_LIMITS.browserTimeoutMs,
    )) as RunOutcome;
    if (!result.ok && result.kind === "timeout") void this.load(); // rebuild after a runaway query
    else this.onStatus("ready");
    return result;
  }

  /** Stops a running query by discarding the worker, then reloads a clean copy of the dataset. */
  cancel() {
    const p = this.pending;
    if (!p) return;
    clearTimeout(p.timer);
    this.pending = null;
    p.resolve({ ok: false, kind: "cancelled", message: "cancelled" });
    void this.load();
  }

  /** Discards the in-memory database and loads the approved dataset again. */
  reset() {
    return this.load();
  }

  dispose() {
    this.kill();
  }

  private kill() {
    this.worker?.terminate();
    this.worker = null;
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.resolve({ ok: false, kind: "cancelled", message: "cancelled" });
      this.pending = null;
    }
  }

  private send(message: Record<string, unknown>, timeoutMs: number): Promise<RunOutcome | { ok: true }> {
    return new Promise((resolve) => {
      const id = this.nextId++;
      const pending: Pending = { id, resolve: resolve as Pending["resolve"] };
      pending.timer = setTimeout(() => {
        if (this.pending?.id !== id) return;
        this.pending = null;
        this.worker?.terminate();
        this.worker = null;
        resolve({ ok: false, kind: "timeout", message: "timeout" });
      }, timeoutMs);
      this.pending = pending;
      this.worker!.postMessage({ ...message, id });
    });
  }
}
