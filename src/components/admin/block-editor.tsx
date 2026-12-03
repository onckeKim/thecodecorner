"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useMemo, useState } from "react";

import { LessonContent } from "@/components/curriculum/lesson-content";
import { contentBlock, type ContentBlock } from "@/lib/content/blocks";
import type { ActionResult } from "@/server/admin/guard";
import { saveBlocksAction } from "@/server/admin/curriculum-actions";

import { ActionMessage, useUnsavedChanges } from "./admin-form";

/**
 * Structured editor for content blocks (lessons, SQL challenge instructions, project briefs).
 * Only the block types the learner renderer supports can be added; each block is validated
 * with the renderer's own schema as you type, and again on the server when saving.
 * Reordering uses Move up / Move down buttons (keyboard accessible, no drag-only controls).
 */
type Draft = { key: string; type: ContentBlock["type"]; f: Record<string, string> };

export const BLOCK_LABELS: Record<ContentBlock["type"], string> = {
  heading: "Heading", paragraph: "Paragraph", list: "List", callout: "Callout", code: "Code example", table: "Table",
  key_terms: "Key terms", example: "Worked example", image: "Image", video: "Video", link: "External link",
  resources: "Downloads (lesson resources)", sql_practice: "SQL practice activity",
};

const LANGS = ["sql", "dax", "excel", "python", "text"];
let seq = 0;
const nextKey = () => `b${++seq}`;

function fromBlock(b: ContentBlock): Draft {
  const f: Record<string, string> = {};
  switch (b.type) {
    case "heading": f.text = b.text; f.level = String(b.level ?? 2); break;
    case "paragraph": f.text = b.text; break;
    case "list": f.style = b.style; f.items = b.items.join("\n"); break;
    case "callout": f.variant = b.variant; f.title = b.title ?? ""; f.text = b.text; break;
    case "code": f.language = b.language; f.filename = b.filename ?? ""; f.code = b.code; break;
    case "table": f.caption = b.caption ?? ""; f.columns = b.columns.join(" | "); f.rows = b.rows.map((r) => r.join(" | ")).join("\n"); break;
    case "key_terms": f.items = b.items.map((i) => `${i.term}: ${i.definition}`).join("\n"); break;
    case "example": f.title = b.title; f.text = b.text ?? ""; f.language = b.code?.language ?? "sql"; f.code = b.code?.code ?? ""; break;
    case "image": f.src = b.src; f.alt = b.alt; f.caption = b.caption ?? ""; break;
    case "video": f.title = b.title; f.url = b.url; f.transcript = b.transcript ?? ""; break;
    case "link": f.url = b.url; f.title = b.title; f.description = b.description ?? ""; break;
    case "resources": f.title = b.title ?? ""; break;
    case "sql_practice": f.dataset = b.dataset; f.title = b.title ?? ""; f.instructions = b.instructions ?? ""; f.starter_sql = b.starter_sql; break;
  }
  return { key: nextKey(), type: b.type, f };
}

const opt = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);
const lines = (v: string | undefined) => (v ?? "").split("\n").map((x) => x.trim()).filter(Boolean);

/** Editor fields → block object (validated afterwards with the shared schema). */
function toRaw(d: Draft): Record<string, unknown> {
  const f = d.f;
  switch (d.type) {
    case "heading": return { type: "heading", text: f.text ?? "", level: Number(f.level ?? 2) };
    case "paragraph": return { type: "paragraph", text: f.text ?? "" };
    case "list": return { type: "list", style: f.style ?? "bullet", items: lines(f.items) };
    case "callout": return { type: "callout", variant: f.variant ?? "hint", title: opt(f.title), text: f.text ?? "" };
    case "code": return { type: "code", language: f.language || "text", filename: opt(f.filename), code: f.code ?? "" };
    case "table": return { type: "table", caption: opt(f.caption), columns: (f.columns ?? "").split("|").map((x) => x.trim()).filter(Boolean), rows: lines(f.rows).map((r) => r.split("|").map((x) => x.trim())) };
    case "key_terms": return { type: "key_terms", items: lines(f.items).map((l) => { const i = l.indexOf(":"); return { term: i > 0 ? l.slice(0, i).trim() : l, definition: i > 0 ? l.slice(i + 1).trim() : "" }; }) };
    case "example": return { type: "example", title: f.title ?? "", text: opt(f.text), code: opt(f.code) ? { language: f.language || "text", code: f.code } : undefined };
    case "image": return { type: "image", src: (f.src ?? "").trim(), alt: (f.alt ?? "").trim(), caption: opt(f.caption) };
    case "video": return { type: "video", title: f.title ?? "", url: (f.url ?? "").trim(), ...(f.transcript?.trim() ? { transcript: f.transcript.trim() } : {}) };
    case "link": return { type: "link", url: (f.url ?? "").trim(), title: f.title ?? "", description: opt(f.description) };
    case "resources": return { type: "resources", title: opt(f.title) };
    case "sql_practice": return { type: "sql_practice", dataset: f.dataset ?? "", title: opt(f.title), instructions: opt(f.instructions), starter_sql: f.starter_sql || "SELECT *\nFROM \nLIMIT 10;" };
  }
}

function blank(type: ContentBlock["type"], datasets: string[]): Draft {
  const defaults: Partial<Record<ContentBlock["type"], Record<string, string>>> = {
    heading: { level: "2" }, list: { style: "bullet" }, callout: { variant: "hint" }, code: { language: "sql" }, example: { language: "sql" },
    sql_practice: { dataset: datasets[0] ?? "", starter_sql: "SELECT *\nFROM \nLIMIT 10;" },
  };
  return { key: nextKey(), type, f: { ...(defaults[type] ?? {}) } };
}

function errorOf(d: Draft): string | null {
  const r = contentBlock.safeParse(toRaw(d));
  if (r.success) return null;
  const i = r.error.issues[0]!;
  const field = String(i.path[0] ?? "");
  const nice: Record<string, string> = { text: "Text", items: "Items", code: "Code", src: "Image address", alt: "Alt text", url: "Address", title: "Title", columns: "Columns", dataset: "Dataset" };
  return `${nice[field] ?? (field || "Block")}: ${i.message === "Too small: expected string to have >=1 characters" ? "required" : i.message}`;
}

type Props = {
  target: "lesson" | "exercise" | "project";
  id: string;
  updatedAt: string;
  initial: unknown;
  datasets: { slug: string; name: string }[];
  allowed?: ContentBlock["type"][];
};

export function BlockEditor({ target, id, updatedAt, initial, datasets, allowed }: Props) {
  const parsedInitial = useMemo(() => (Array.isArray(initial) ? initial : []).map((b) => contentBlock.safeParse(b)).filter((r) => r.success).map((r) => fromBlock(r.data!)), [initial]);
  const [blocks, setBlocks] = useState<Draft[]>(parsedInitial);
  const [dirty, setDirty] = useState(false);
  const [adding, setAdding] = useState<ContentBlock["type"]>("paragraph");
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [state, action, pending] = useActionState(async (prev: ActionResult, fd: FormData) => {
    const r = await saveBlocksAction(prev, fd);
    if (r.status === "success") setDirty(false);
    return r;
  }, { status: "idle" } as ActionResult);
  const router = useRouter();
  useUnsavedChanges(dirty);
  useEffect(() => {
    if (state.status === "success") router.refresh();
  }, [state, router]);

  const types = (allowed ?? (Object.keys(BLOCK_LABELS) as ContentBlock["type"][])).filter((t) => t !== "sql_practice" || datasets.length);
  const errors = blocks.map(errorOf);
  const invalid = errors.filter(Boolean).length;
  const update = (i: number, key: string, value: string) => {
    setBlocks((bs) => bs.map((b, j) => (j === i ? { ...b, f: { ...b.f, [key]: value } } : b)));
    setDirty(true);
  };
  const move = (i: number, d: -1 | 1) => {
    setBlocks((bs) => {
      const n = [...bs];
      const j = i + d;
      if (j < 0 || j >= n.length) return bs;
      [n[i], n[j]] = [n[j]!, n[i]!];
      return n;
    });
    setDirty(true);
  };
  const remove = (i: number) => {
    setBlocks((bs) => bs.filter((_, j) => j !== i));
    setDirty(true);
  };
  const preview = blocks.map(toRaw);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Editor mode">
        <button type="button" role="tab" aria-selected={mode === "edit"} className={`btn btn--sm ${mode === "edit" ? "btn--primary" : "btn--ghost"}`} onClick={() => setMode("edit")}>Edit blocks</button>
        <button type="button" role="tab" aria-selected={mode === "preview"} className={`btn btn--sm ${mode === "preview" ? "btn--primary" : "btn--ghost"}`} onClick={() => setMode("preview")}>Preview</button>
        <span className="text-xs text-muted">{blocks.length} block{blocks.length === 1 ? "" : "s"}{invalid ? ` · ${invalid} need${invalid === 1 ? "s" : ""} attention` : ""}{dirty ? " · unsaved changes" : ""}</span>
      </div>

      {mode === "preview" ? (
        <div className="card grid gap-5" aria-label="Preview">
          {preview.length ? <LessonContent content={preview} resources={[]} datasets={[]} /> : <p className="text-muted">No content yet.</p>}
          <p className="text-xs text-subtle">Downloads and SQL practice show their real content on the full lesson preview page.</p>
        </div>
      ) : (
        <ol className="m-0 grid list-none gap-3 p-0">
          {blocks.map((b, i) => (
            <li key={b.key} className="card grid gap-3 p-4" aria-label={`Block ${i + 1}: ${BLOCK_LABELS[b.type]}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-code text-xs uppercase tracking-wide text-accent">{i + 1}. {BLOCK_LABELS[b.type]}</span>
                <span className="flex gap-1">
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move block ${i + 1} up`}>↑</button>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => move(i, 1)} disabled={i === blocks.length - 1} aria-label={`Move block ${i + 1} down`}>↓</button>
                  <button type="button" className="btn btn--ghost btn--sm text-error" onClick={() => remove(i)} aria-label={`Remove block ${i + 1}`}>Remove</button>
                </span>
              </div>
              <BlockFields d={b} i={i} update={update} datasets={datasets} />
              {errors[i] && <p className="m-0 text-sm text-error" role="alert">{errors[i]}</p>}
            </li>
          ))}
        </ol>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div className="field">
          <label htmlFor={`add-${id}`}>Add a block</label>
          <select id={`add-${id}`} className="input" value={adding} onChange={(e) => setAdding(e.target.value as ContentBlock["type"])}>
            {types.map((t) => <option key={t} value={t}>{BLOCK_LABELS[t]}</option>)}
          </select>
        </div>
        <button type="button" className="btn btn--ghost" onClick={() => { setBlocks((bs) => [...bs, blank(adding, datasets.map((d) => d.slug))]); setDirty(true); setMode("edit"); }}>Add</button>
      </div>

      <form action={action} className="grid gap-2">
        <input type="hidden" name="target" value={target} />
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="_updated_at" value={updatedAt} />
        <input type="hidden" name="blocks" value={JSON.stringify(preview)} />
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn--primary" disabled={pending || invalid > 0 || !dirty} aria-busy={pending}>{pending ? "Saving…" : "Save content"}</button>
          {invalid > 0 && <span className="text-sm text-error">Fix the highlighted blocks before saving.</span>}
        </div>
        <ActionMessage state={state} />
      </form>
    </div>
  );
}

function BlockFields({ d, i, update, datasets }: { d: Draft; i: number; update: (i: number, k: string, v: string) => void; datasets: { slug: string; name: string }[] }) {
  const id = (k: string) => `blk-${d.key}-${k}`;
  const text = (k: string, label: string, opts: { rows?: number; hint?: string; mono?: boolean; placeholder?: string } = {}) => (
    <div className="field">
      <label htmlFor={id(k)}>{label}</label>
      {opts.rows ? (
        <textarea id={id(k)} className={`input ${opts.mono ? "font-code text-sm" : ""}`} rows={opts.rows} value={d.f[k] ?? ""} placeholder={opts.placeholder} onChange={(e) => update(i, k, e.target.value)} />
      ) : (
        <input id={id(k)} className="input" value={d.f[k] ?? ""} placeholder={opts.placeholder} onChange={(e) => update(i, k, e.target.value)} />
      )}
      {opts.hint && <span className="hint">{opts.hint}</span>}
    </div>
  );
  const select = (k: string, label: string, options: [string, string][]) => (
    <div className="field">
      <label htmlFor={id(k)}>{label}</label>
      <select id={id(k)} className="input" value={d.f[k] ?? ""} onChange={(e) => update(i, k, e.target.value)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
  const inline = "Supports **bold**, *italic* and `code`.";
  switch (d.type) {
    case "heading": return <div className="grid gap-3 sm:grid-cols-[1fr_160px]">{text("text", "Heading text")}{select("level", "Level", [["2", "Section (H2)"], ["3", "Sub-section (H3)"]])}</div>;
    case "paragraph": return text("text", "Text", { rows: 4, hint: inline });
    case "list": return <>{select("style", "Style", [["bullet", "Bulleted"], ["number", "Numbered"]])}{text("items", "Items (one per line)", { rows: 4, hint: inline })}</>;
    case "callout": return <>{select("variant", "Type", [["hint", "Hint"], ["success", "Success"], ["error", "Warning"]])}{text("title", "Title (optional)")}{text("text", "Text", { rows: 3, hint: inline })}</>;
    case "code": return <>{select("language", "Language", LANGS.map((l) => [l, l.toUpperCase()]))}{text("filename", "File name (optional)")}{text("code", "Code", { rows: 6, mono: true })}</>;
    case "table": return <>{text("caption", "Caption (optional)")}{text("columns", "Columns (separate with |)", { placeholder: "Branch | Revenue" })}{text("rows", "Rows (one per line, cells separated with |)", { rows: 5, mono: true })}</>;
    case "key_terms": return text("items", "Terms (one per line: Term: definition)", { rows: 5, placeholder: "KPI: A measurable value showing progress towards a goal" });
    case "example": return <>{text("title", "Title")}{text("text", "Explanation (optional)", { rows: 3, hint: inline })}{select("language", "Code language", LANGS.map((l) => [l, l.toUpperCase()]))}{text("code", "Code (optional)", { rows: 5, mono: true })}</>;
    case "image": return <>{text("src", "Image address (https)", { placeholder: "https://…", hint: "Use an https image you have the right to use." })}{text("alt", "Alt text (describe the image for screen-reader users)")}{text("caption", "Caption (optional)")}</>;
    case "video": return <>{text("title", "Title")}{text("url", "Video address (https)", { hint: "YouTube and Vimeo links are embedded privately; other addresses appear as a link." })}{text("transcript", "Transcript (recommended)", { rows: 5, hint: "Shown below the video for learners who can't watch or hear it. Essential learning shouldn't be video-only." })}</>;
    case "link": return <>{text("url", "Address (https)")}{text("title", "Link text")}{text("description", "Description (optional)")}</>;
    case "resources": return <>{text("title", "Heading (optional)", { hint: "Shows the lesson's downloads here. Add files under Resources on this lesson." })}</>;
    case "sql_practice": return <>{select("dataset", "Training dataset", datasets.map((x) => [x.slug, x.name]))}{text("title", "Title (optional)")}{text("instructions", "Instructions (optional)", { rows: 2 })}{text("starter_sql", "Starter SQL", { rows: 4, mono: true })}</>;
  }
}
