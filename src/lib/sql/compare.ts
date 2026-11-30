/**
 * Result-based challenge validation (pure, deterministic, server-authoritative).
 *
 * The learner's query result is compared with the protected expected result. SQL text is
 * never compared, so any query that produces the right result passes. Feedback only uses
 * shapes, counts and the column names the task already states; it never reveals expected
 * values.
 */

export type Cell = string | number | null;
export type ResultSet = { columns: string[]; rows: Cell[][] };

export type CompareConfig = {
  /** Rows must appear in the expected order (only when the task asks for sorting). */
  orderMatters: boolean;
  /** "names": columns matched by (case-insensitive) name, so aliases matter. "position": by position, any names. */
  columnMatch: "names" | "position";
  /** Extra columns beyond the expected ones are tolerated (names mode only). */
  allowExtraColumns: boolean;
  /** Absolute tolerance for numeric values. */
  numericTolerance: number;
  /** Text comparison is case-sensitive (default true: values are preserved). */
  caseSensitive: boolean;
  /** Treat results as sets (duplicates ignored). Default false: multiplicity matters. */
  ignoreDuplicates: boolean;
};

export const DEFAULT_COMPARE: CompareConfig = {
  orderMatters: false,
  columnMatch: "names",
  allowExtraColumns: false,
  numericTolerance: 0.005,
  caseSensitive: true,
  ignoreDuplicates: false,
};

export type FeedbackCode =
  | "correct"
  | "missing_column"
  | "extra_columns"
  | "column_count"
  | "too_many_rows"
  | "too_few_rows"
  | "duplicates"
  | "missing_rows_empty"
  | "wrong_order"
  | "null_mismatch"
  | "values_mismatch";

export type CompareOutcome = { passed: boolean; code: FeedbackCode; message: string };

const NUMERIC = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const asNumber = (v: Cell): number | null =>
  typeof v === "number" ? v : typeof v === "string" && NUMERIC.test(v.trim()) ? Number(v) : null;

/** Cell equality with SQL NULL semantics kept distinct from '', 0, 'NULL' and false. */
export function cellsEqual(a: Cell, b: Cell, cfg: CompareConfig): boolean {
  if (a === null || b === null) return a === null && b === null;
  const na = asNumber(a);
  const nb = asNumber(b);
  if (na !== null && nb !== null && (typeof a === "number" || typeof b === "number")) {
    return Math.abs(na - nb) <= cfg.numericTolerance + Number.EPSILON * Math.max(1, Math.abs(na), Math.abs(nb));
  }
  const sa = String(a);
  const sb = String(b);
  return cfg.caseSensitive ? sa === sb : sa.toLowerCase() === sb.toLowerCase();
}

const rowsEqual = (a: Cell[], b: Cell[], cfg: CompareConfig) => a.length === b.length && a.every((v, i) => cellsEqual(v, b[i]!, cfg));
const plural = (n: number, s: string) => `${n} ${s}${n === 1 ? "" : "s"}`;

/** Greedy multiset matching: how many expected rows find a distinct equal actual row. */
function matchCount(actual: Cell[][], expected: Cell[][], cfg: CompareConfig): number {
  const used = new Array(actual.length).fill(false);
  let matched = 0;
  for (const e of expected) {
    const i = actual.findIndex((a, k) => !used[k] && rowsEqual(a, e, cfg));
    if (i !== -1) { used[i] = true; matched++; }
  }
  return matched;
}

function dedupe(rows: Cell[][], cfg: CompareConfig): Cell[][] {
  const out: Cell[][] = [];
  for (const r of rows) if (!out.some((o) => rowsEqual(o, r, cfg))) out.push(r);
  return out;
}

export function compareResults(actual: ResultSet, expected: ResultSet, config: Partial<CompareConfig> = {}): CompareOutcome {
  const cfg = { ...DEFAULT_COMPARE, ...config };
  const norm = (s: string) => s.trim().toLowerCase();

  // 1. Columns -------------------------------------------------------------------------
  let mapping: number[];
  if (cfg.columnMatch === "names") {
    mapping = [];
    for (const col of expected.columns) {
      const idx = actual.columns.findIndex((c) => norm(c) === norm(col));
      if (idx === -1) {
        return {
          passed: false,
          code: "missing_column",
          message: `Your result doesn't have a column named \`${col}\`. The task expects these columns: ${expected.columns.map((c) => `\`${c}\``).join(", ")}. Use AS to name a calculated column.`,
        };
      }
      mapping.push(idx);
    }
    if (!cfg.allowExtraColumns && actual.columns.length > expected.columns.length) {
      return {
        passed: false,
        code: "extra_columns",
        message: `Your result has ${plural(actual.columns.length, "column")}, but the task asks for exactly ${plural(expected.columns.length, "column")}: ${expected.columns.map((c) => `\`${c}\``).join(", ")}. Remove the extra columns from SELECT.`,
      };
    }
  } else {
    if (actual.columns.length !== expected.columns.length) {
      return {
        passed: false,
        code: "column_count",
        message: `Your result has ${plural(actual.columns.length, "column")}; the task expects ${plural(expected.columns.length, "column")}.`,
      };
    }
    mapping = expected.columns.map((_, i) => i);
  }
  let got = actual.rows.map((r) => mapping.map((i) => (r[i] === undefined ? null : r[i]!)));
  let want = expected.rows;

  if (cfg.ignoreDuplicates) {
    got = dedupe(got, cfg);
    want = dedupe(want, cfg);
  }

  // 2. Row counts ------------------------------------------------------------------------
  if (got.length !== want.length) {
    if (!cfg.ignoreDuplicates && got.length > want.length && dedupe(got, cfg).length === want.length && matchCount(got, want, cfg) === want.length) {
      return {
        passed: false,
        code: "duplicates",
        message: `Your result contains duplicate rows (${got.length} rows instead of ${want.length}). The task asks for each value only once. Look at DISTINCT or GROUP BY.`,
      };
    }
    if (got.length === 0) {
      return {
        passed: false,
        code: "missing_rows_empty",
        message: `Your query ran but returned no rows; the expected result has ${plural(want.length, "row")}. Check your WHERE conditions: text comparisons are exact, e.g. 'Delivered' is not 'delivered'.`,
      };
    }
    return got.length > want.length
      ? { passed: false, code: "too_many_rows", message: `Your query returned ${plural(got.length, "row")}; the expected result has ${plural(want.length, "row")}. Your result includes rows it shouldn't: check your filter conditions, JOINs and grouping.` }
      : { passed: false, code: "too_few_rows", message: `Your query returned ${plural(got.length, "row")}; the expected result has ${plural(want.length, "row")}. Some rows are missing: check whether a condition is too strict or a JOIN drops rows.` };
  }

  // 3. Values (and order) ----------------------------------------------------------------------
  const matched = matchCount(got, want, cfg);
  if (matched === want.length) {
    if (cfg.orderMatters && !got.every((r, i) => rowsEqual(r, want[i]!, cfg))) {
      return { passed: false, code: "wrong_order", message: "Your result has the right rows, but they're not in the order the task asks for. Check your ORDER BY column and direction (ASC/DESC)." };
    }
    return { passed: true, code: "correct", message: "Correct! Your query returns exactly the expected result." };
  }

  // NULL-specific diagnosis: the only differences are NULL vs a value.
  const nullOnly = (() => {
    const pending = want.filter((e) => !got.some((g) => rowsEqual(g, e, cfg)));
    const extra = got.filter((g) => !want.some((e) => rowsEqual(g, e, cfg)));
    if (!pending.length || pending.length !== extra.length) return false;
    return pending.every((e) => extra.some((g) => e.every((v, i) => cellsEqual(v, g[i]!, cfg) || (v === null) !== (g[i] === null))));
  })();
  if (nullOnly) {
    return { passed: false, code: "null_mismatch", message: "Some values are NULL where a value is expected, or the other way round. Remember that NULL means “no value”: use IS NULL / IS NOT NULL, not = NULL." };
  }
  return {
    passed: false,
    code: "values_mismatch",
    message: `Your result has the right shape (${plural(want.length, "row")} × ${plural(expected.columns.length, "column")}), but only ${matched} of ${want.length} rows match the expected values. Check your conditions and calculations.`,
  };
}
