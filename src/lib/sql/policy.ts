/**
 * Learner SQL statement policy (layer 1 of several; see docs in README "SQL engine").
 *
 * Runs before any execution, in the browser and again on the server. It tokenises the
 * query (respecting strings, quoted identifiers and comments, so keywords can't be hidden
 * inside them or smuggled past with comments) and allows exactly one read-only statement:
 * SELECT, WITH … SELECT or VALUES. The execution engine adds further layers (a fresh
 * in-memory copy of the dataset per execution, PRAGMA query_only, a heap limit, a timeout).
 */

export const SQL_LIMITS = {
  /** Characters per query. */
  maxQueryLength: 5000,
  /** Rows shown in the playground / Run Query. */
  maxDisplayRows: 200,
  /** Rows read when grading a challenge (anything larger can't be a correct answer). */
  maxGradingRows: 5000,
  /** Characters kept per cell when displaying results. */
  maxCellChars: 1000,
  /** Browser execution timeout (the worker is terminated and rebuilt). */
  browserTimeoutMs: 5000,
  /** Server execution timeout for challenge grading. */
  serverTimeoutMs: 4000,
} as const;

export type PolicyCode =
  | "empty"
  | "too_long"
  | "unterminated"
  | "multiple_statements"
  | "not_read_only"
  | "blocked_keyword"
  | "system_object"
  | "invalid_character";

export type PolicyResult = { ok: true; sql: string } | { ok: false; code: PolicyCode; message: string };

type Token = { kind: "word" | "string" | "quoted" | "symbol" | "number"; text: string; index: number };

/** Statements and keywords that change data, schema, settings or files. */
const BLOCKED = new Set([
  "INSERT", "UPDATE", "DELETE", "DROP", "ALTER", "CREATE", "ATTACH", "DETACH", "PRAGMA", "VACUUM",
  "REINDEX", "ANALYZE", "BEGIN", "COMMIT", "ROLLBACK", "SAVEPOINT", "RELEASE", "TRANSACTION", "TRIGGER",
  "UPSERT", "TRUNCATE", "GRANT", "REVOKE", "MERGE", "CALL", "EXEC", "EXECUTE", "COPY", "LOAD",
]);
/** Functions that touch files or extensions in some SQLite builds. */
const BLOCKED_FUNCTIONS = new Set(["LOAD_EXTENSION", "READFILE", "WRITEFILE", "EDIT", "FTS3_TOKENIZER", "SQLITE_COMPILEOPTION_GET"]);
const ALLOWED_FIRST = new Set(["SELECT", "WITH", "VALUES"]);

function tokenize(sql: string): Token[] | { error: PolicyCode } {
  const tokens: Token[] = [];
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i]!;
    if (/\s/.test(c)) { i++; continue; }
    if (c === "-" && sql[i + 1] === "-") { while (i < n && sql[i] !== "\n") i++; continue; }
    if (c === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2);
      if (end === -1) return { error: "unterminated" };
      i = end + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") {
      const start = i;
      i++;
      let closed = false;
      while (i < n) {
        if (sql[i] === c) {
          if (sql[i + 1] === c) { i += 2; continue; } // escaped quote
          closed = true;
          i++;
          break;
        }
        i++;
      }
      if (!closed) return { error: "unterminated" };
      tokens.push({ kind: c === "'" ? "string" : "quoted", text: sql.slice(start, i), index: start });
      continue;
    }
    if (c === "[") {
      const end = sql.indexOf("]", i + 1);
      if (end === -1) return { error: "unterminated" };
      tokens.push({ kind: "quoted", text: sql.slice(i, end + 1), index: i });
      i = end + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const start = i;
      while (i < n && /[A-Za-z0-9_$]/.test(sql[i]!)) i++;
      tokens.push({ kind: "word", text: sql.slice(start, i), index: start });
      continue;
    }
    if (/[0-9.]/.test(c)) {
      const start = i;
      while (i < n && /[0-9.eExX_a-fA-F]/.test(sql[i]!)) i++;
      tokens.push({ kind: "number", text: sql.slice(start, i), index: start });
      continue;
    }
    tokens.push({ kind: "symbol", text: c, index: i });
    i++;
  }
  return tokens;
}

const unquote = (t: Token) => (t.kind === "quoted" ? t.text.slice(1, -1) : t.text);

export function checkSqlPolicy(input: string): PolicyResult {
  const sql = input ?? "";
  if (sql.length > SQL_LIMITS.maxQueryLength) {
    return { ok: false, code: "too_long", message: `Queries can be at most ${SQL_LIMITS.maxQueryLength.toLocaleString("en-GB")} characters.` };
  }
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(sql)) {
    return { ok: false, code: "invalid_character", message: "Your query contains an invalid control character. Try retyping it." };
  }
  const tokens = tokenize(sql);
  if (!Array.isArray(tokens)) {
    return { ok: false, code: "unterminated", message: "A quote, bracket or /* comment */ isn't closed. Check that every opening quote has a matching closing quote." };
  }
  if (!tokens.length) return { ok: false, code: "empty", message: "Write a query first. For example: SELECT * FROM customers;" };

  // One statement only: a semicolon may appear only at the very end.
  const semi = tokens.findIndex((t) => t.kind === "symbol" && t.text === ";");
  if (semi !== -1 && tokens.slice(semi + 1).some((t) => !(t.kind === "symbol" && t.text === ";"))) {
    return { ok: false, code: "multiple_statements", message: "Run one statement at a time. Remove everything after the first semicolon (;)." };
  }
  const body = semi === -1 ? tokens : tokens.slice(0, semi);
  if (!body.length) return { ok: false, code: "empty", message: "Write a query first. For example: SELECT * FROM customers;" };

  const first = body[0]!;
  if (first.kind !== "word" || !ALLOWED_FIRST.has(first.text.toUpperCase())) {
    const word = first.kind === "word" ? first.text.toUpperCase() : "";
    return {
      ok: false,
      code: "not_read_only",
      message: BLOCKED.has(word) || word === "REPLACE" || word === "EXPLAIN"
        ? `${word} statements aren't available here. This environment is read-only: write a SELECT query to explore the data.`
        : "Start your query with SELECT (or WITH for a common table expression).",
    };
  }
  for (let k = 0; k < body.length; k++) {
    const t = body[k]!;
    if (t.kind === "word") {
      const upper = t.text.toUpperCase();
      if (BLOCKED.has(upper)) {
        return { ok: false, code: "blocked_keyword", message: `${upper} isn't allowed here. This environment is read-only, so queries can only read data with SELECT.` };
      }
      if (BLOCKED_FUNCTIONS.has(upper)) {
        return { ok: false, code: "blocked_keyword", message: `The ${t.text} function isn't available in this environment.` };
      }
    }
    if (t.kind === "word" || t.kind === "quoted") {
      const name = unquote(t).toLowerCase();
      if (name.startsWith("sqlite_") || name.startsWith("pragma_")) {
        return { ok: false, code: "system_object", message: "System tables aren't available. Use the schema panel to see the tables and columns you can query." };
      }
    }
  }
  const lastIndex = semi === -1 ? sql.length : tokens[semi]!.index;
  return { ok: true, sql: sql.slice(0, lastIndex).trim() };
}
