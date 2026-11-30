/**
 * Turns SQLite error messages into learner-friendly feedback. Only names from the learner's
 * own query (tables, columns, tokens) are echoed back; nothing about the engine or server.
 */
export type SqlErrorCode =
  | "syntax"
  | "unknown_table"
  | "unknown_column"
  | "ambiguous_column"
  | "function"
  | "grouping"
  | "read_only"
  | "too_complex"
  | "timeout"
  | "too_many_rows"
  | "unavailable"
  | "other";

export type FriendlyError = { code: SqlErrorCode; title: string; message: string };

const clip = (s: string) => (s.length > 60 ? `${s.slice(0, 57)}…` : s);

export function friendlySqlError(raw: string): FriendlyError {
  const msg = String(raw ?? "").replace(/^Error:\s*/, "").trim();
  let m: RegExpMatchArray | null;
  if ((m = msg.match(/no such table: ([\w.]+)/i))) {
    return { code: "unknown_table", title: "Unknown table", message: `There's no table called “${clip(m[1]!)}”. Check the spelling against the schema panel.` };
  }
  if ((m = msg.match(/no such column: ([\w."]+)/i))) {
    return { code: "unknown_column", title: "Unknown column", message: `There's no column called “${clip(m[1]!)}” in the tables you're querying. Check the schema panel, or whether you need a JOIN to reach that column. Text values need single quotes, e.g. 'Delivered'.` };
  }
  if ((m = msg.match(/ambiguous column name: ([\w.]+)/i))) {
    return { code: "ambiguous_column", title: "Ambiguous column", message: `“${clip(m[1]!)}” exists in more than one of your tables. Prefix it with the table name or alias, e.g. s.${clip(m[1]!)}.` };
  }
  if ((m = msg.match(/near "([^"]*)": syntax error/i))) {
    return { code: "syntax", title: "Syntax error", message: `SQL couldn't understand the query near “${clip(m[1]!)}”. Look for a missing comma, a misspelt keyword or an unclosed bracket around that point.` };
  }
  if (/incomplete input/i.test(msg)) {
    return { code: "syntax", title: "Incomplete query", message: "The query ends too early. Check for an unfinished clause, e.g. WHERE with no condition, or a missing closing bracket." };
  }
  if (/misuse of aggregate|aggregate functions are not allowed|GROUP BY/i.test(msg)) {
    return { code: "grouping", title: "Grouping problem", message: "Aggregate functions (COUNT, SUM, AVG…) can't be used there. Filter groups with HAVING instead of WHERE, and make sure non-aggregated columns are in GROUP BY." };
  }
  if ((m = msg.match(/no such function: (\w+)/i))) {
    return { code: "function", title: "Unknown function", message: `${clip(m[1]!)}() isn't available in SQLite. Check the spelling, or the dialect notes for the SQLite equivalent.` };
  }
  if ((m = msg.match(/wrong number of arguments to function (\w+)/i))) {
    return { code: "function", title: "Function arguments", message: `${clip(m[1]!)}() was given the wrong number of arguments.` };
  }
  if (/readonly|read-only|query_only/i.test(msg)) {
    return { code: "read_only", title: "Read-only environment", message: "This environment is read-only. Queries can read data but not change it." };
  }
  if (/out of memory|too big|too many/i.test(msg)) {
    return { code: "too_complex", title: "Query too large", message: "This query needs more memory than the practice environment allows. Try filtering or limiting the rows, and check your JOIN conditions." };
  }
  if ((m = msg.match(/(\d+) values for (\d+) columns|SELECTs to the left and right of (UNION|INTERSECT|EXCEPT) do not have the same number/i))) {
    return { code: "syntax", title: "Column count mismatch", message: "Both sides of a UNION/INTERSECT/EXCEPT must return the same number of columns." };
  }
  return { code: "other", title: "Query error", message: "The query couldn't run. Check table and column names, quotes and commas, then try again." };
}

export const TIMEOUT_ERROR: FriendlyError = {
  code: "timeout",
  title: "Query took too long",
  message: "The query was stopped after a few seconds. This usually means a JOIN without a matching ON condition multiplied the rows. Check your JOIN conditions, or add a WHERE clause.",
};
export const UNAVAILABLE_ERROR: FriendlyError = {
  code: "unavailable",
  title: "SQL engine unavailable",
  message: "The SQL engine couldn't start. Check your connection and reload the page.",
};
