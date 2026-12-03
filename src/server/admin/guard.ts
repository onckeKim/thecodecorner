import "server-only";

import { assertAdmin, assertReviewer, AuthorizationError } from "@/server/auth/session";
import type { Viewer } from "@/types/domain";
import { logEvent } from "@/server/observability/log";

/**
 * Central authorisation and error handling for admin server actions.
 *
 * Every admin mutation goes through adminAction()/reviewerAction(): the role is checked on the
 * server for each call (never trusted from the UI), and the database checks it again (RLS and
 * SECURITY DEFINER functions with is_admin() / can_review_projects()). Database errors are
 * turned into short admin-readable messages; raw SQL, stack traces and ids are never returned.
 */
export type ActionResult = {
  status: "idle" | "success" | "error";
  message?: string;
  /** Field name → message, for server-side validation errors. */
  fieldErrors?: Record<string, string>;
  /** The record changed since the form was loaded (optimistic concurrency). */
  conflict?: boolean;
  /** Where the client should go next (e.g. the new record). */
  redirectTo?: string;
  /** Free-form data for the caller (e.g. test results). */
  data?: unknown;
};

export const idle: ActionResult = { status: "idle" };
export const ok = (message: string, extra: Partial<ActionResult> = {}): ActionResult => ({ status: "success", message, ...extra });
export const fail = (message: string, extra: Partial<ActionResult> = {}): ActionResult => ({ status: "error", message, ...extra });

export class AdminInputError extends Error {
  constructor(message: string, public fieldErrors?: Record<string, string>) {
    super(message);
  }
}

type PgError = { code?: string; message?: string; details?: string | null };

const clean = (m: string) =>
  m
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "")
    .replace(/Question\s+needs/g, "A question needs")
    .replace(/\s{2,}/g, " ")
    .trim();

/** Maps a PostgREST / Postgres error to a safe message. */
export function dbErrorMessage(error: PgError): string {
  const msg = error.message ?? "";
  switch (error.code) {
    case "23505": {
      const m = /Key \(([^)]+)\)/.exec(error.details ?? "");
      return m?.[1]?.includes("slug") || /slug/.test(msg) ? "That slug is already used here. Choose another." : "That would create a duplicate.";
    }
    case "23514":
    case "22023":
    case "P0002":
    case "40001":
      // Messages raised by our own validation functions and triggers are written for admins.
      if (/violates check constraint/.test(msg)) return "One of the values is out of range or not allowed.";
      return clean(msg);
    case "23503":
      return /Learners have activity|used by/.test(msg) ? clean(msg) : "Other content depends on this item, so it can't be removed.";
    case "42501":
      return /row-level security/.test(msg) ? "You don't have permission to change this." : clean(msg);
    case "22P02":
    case "23502":
      return "Some required information is missing or invalid.";
    default:
      return "The change couldn't be saved. Please try again.";
  }
}

async function run(check: () => Promise<Viewer>, fn: (viewer: Viewer) => Promise<ActionResult>): Promise<ActionResult> {
  let viewer: Viewer;
  try {
    viewer = await check();
  } catch (e) {
    return fail(e instanceof AuthorizationError ? (e.message === "Please sign in." ? "Your session has expired. Sign in again." : "You don't have permission to do that.") : "Not allowed.");
  }
  try {
    return await fn(viewer);
  } catch (e) {
    if (e instanceof AdminInputError) return fail(e.message, { fieldErrors: e.fieldErrors });
    if (e && typeof e === "object" && "code" in e) return fail(dbErrorMessage(e as PgError));
    logEvent("error", "admin.action_failed", { detail: e instanceof Error ? e.message : "unknown" });
    return fail("Something went wrong. Please try again.");
  }
}

/** Runs an admin-only server action. */
export const adminAction = (fn: (viewer: Viewer) => Promise<ActionResult>) => run(assertAdmin, fn);
/** Runs a reviewer (or admin) server action. */
export const reviewerAction = (fn: (viewer: Viewer) => Promise<ActionResult>) => run(assertReviewer, fn);

/** Throws the Supabase error (handled by adminAction) or returns the data. */
export function must<T>(res: { data: T; error: PgError | null }): T {
  if (res.error) throw res.error;
  return res.data;
}

/** Like must(), for single-row queries: throws when the row is missing. */
export function one<T>(res: { data: T; error: PgError | null }): NonNullable<T> {
  if (res.error) throw res.error;
  if (res.data == null) throw { code: "P0002", message: "Item not found" };
  return res.data as NonNullable<T>;
}
