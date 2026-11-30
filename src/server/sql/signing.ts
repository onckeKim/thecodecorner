import "server-only";

import { createHash, createHmac } from "node:crypto";

/**
 * Signs requests to the grading functions in the database (get_sql_challenge_key,
 * record_sql_attempt). They are called with the learner's own session, so the database
 * still checks who the learner is and what they may access; the signature proves the
 * request came from this server, so a learner calling the API directly can't fetch
 * expected results or record a fake pass. The secret never leaves the server.
 */
export class GradingNotConfiguredError extends Error {
  constructor() {
    super("SQL grading is not configured (SQL_GRADER_SECRET is missing).");
    this.name = "GradingNotConfiguredError";
  }
}

function secret(): string {
  const value = process.env.SQL_GRADER_SECRET;
  if (!value || value.length < 32) throw new GradingNotConfiguredError();
  return value;
}

export const sha256Hex = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
export const nowSeconds = () => Math.floor(Date.now() / 1000);
export const sign = (payload: string) => createHmac("sha256", secret()).update(payload, "utf8").digest("hex");

export function signKeyRequest(exerciseId: string, userId: string, issuedAt: number) {
  return sign(`key|${exerciseId}|${userId}|${issuedAt}`);
}

export function signAttempt(a: {
  exerciseId: string;
  userId: string;
  requestId: string;
  issuedAt: number;
  passed: boolean;
  status: string;
  feedbackCode: string;
  durationMs: number | null;
  sql: string;
  meta: string;
}) {
  return sign(
    [
      "attempt", a.exerciseId, a.userId, a.requestId, a.issuedAt, a.passed ? 1 : 0, a.status, a.feedbackCode,
      a.durationMs ?? -1, sha256Hex(a.sql), sha256Hex(a.meta),
    ].join("|"),
  );
}
