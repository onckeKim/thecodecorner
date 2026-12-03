/**
 * Structured operational logging.
 *
 * One JSON line per event on stdout/stderr, which the hosting platform's function logs
 * collect (Netlify/Vercel). Fields are filtered before anything is written: values whose key
 * looks like a secret or personal data are replaced, long strings are cut, and only plain
 * values are kept, so passwords, tokens, cookies, emails and learner content never reach the
 * logs.
 *
 * Optional alerting: when ALERT_WEBHOOK_URL (server-only) is set, error-level events are also
 * POSTed as a short JSON message ({ text, event, ... }) to that URL, at most once per event
 * name every five minutes per server instance. Any chat/incident tool with an incoming webhook
 * works; nothing is sent when it isn't set.
 */
export type LogLevel = "info" | "warn" | "error";
type Field = string | number | boolean | null | undefined;

const REDACT = /pass(word)?|token|secret|key$|authorization|cookie|email|signature|sql$|query|answer|content|name$/i;
const lastAlert = new Map<string, number>();

export function sanitizeFields(fields: Record<string, unknown>): Record<string, Field> {
  const out: Record<string, Field> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (REDACT.test(k)) { out[k] = "[redacted]"; continue; }
    if (v === null || v === undefined || typeof v === "number" || typeof v === "boolean") out[k] = v as Field;
    else if (typeof v === "string") out[k] = v.length > 160 ? `${v.slice(0, 160)}…` : v;
    else out[k] = "[omitted]";
  }
  return out;
}

export function logEvent(level: LogLevel, event: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, env: process.env.DEPLOYMENT_ENVIRONMENT ?? process.env.NODE_ENV, ...sanitizeFields(fields) });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
  if (level === "error") void alert(event, fields);
}

async function alert(event: string, fields: Record<string, unknown>) {
  const url = process.env.ALERT_WEBHOOK_URL;
  if (!url || !url.startsWith("https://")) return;
  const now = Date.now();
  if ((lastAlert.get(event) ?? 0) > now - 5 * 60_000) return;
  lastAlert.set(event, now);
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: `The Code Corner (${process.env.DEPLOYMENT_ENVIRONMENT ?? "unknown"}): ${event}`, event, ...sanitizeFields(fields) }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Alerting must never break the request that triggered it.
  }
}
