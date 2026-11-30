"use client";

import { useId, useRef } from "react";

import { SQL_LIMITS } from "@/lib/sql/policy";

/**
 * SQL editor: the design system's textarea.editor (a native textarea keeps full keyboard,
 * screen-reader, mobile and copy/paste support without a heavy editor library).
 * Tab indents by two spaces; press Esc first to move focus out with Tab.
 * Ctrl/⌘ + Enter runs the query.
 */
export function SqlEditor({
  value,
  onChange,
  onRun,
  disabled,
  label = "Your SQL query",
  rows = 8,
}: {
  value: string;
  onChange: (v: string) => void;
  onRun?: () => void;
  disabled?: boolean;
  label?: string;
  rows?: number;
}) {
  const id = useId();
  const escaped = useRef(false);
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">{label}</label>
      <textarea
        id={id}
        className="editor"
        value={value}
        rows={rows}
        maxLength={SQL_LIMITS.maxQueryLength}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        disabled={disabled}
        aria-describedby={`${id}-help`}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            onRun?.();
            return;
          }
          if (e.key === "Escape") { escaped.current = true; return; }
          if (e.key === "Tab" && !e.shiftKey && !escaped.current) {
            e.preventDefault();
            const el = e.currentTarget;
            const { selectionStart: s, selectionEnd: end } = el;
            const next = `${value.slice(0, s)}  ${value.slice(end)}`;
            onChange(next);
            requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2));
          }
          escaped.current = false;
        }}
      />
      <p id={`${id}-help`} className="m-0 font-code text-xs text-subtle">
        Ctrl/⌘ + Enter runs · Tab indents (press Esc, then Tab, to leave the editor) · SQLite dialect, read-only
      </p>
    </div>
  );
}
