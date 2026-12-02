import "server-only";

import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

import { SLUG_RE, slugify } from "./common";
import { AdminInputError, fail, must, type ActionResult } from "./guard";

/** Form value helpers (server-side validation; the browser's checks are only conveniences). */
export const optText = (max: number) => z.preprocess((v) => (v == null ? "" : typeof v === "string" ? v.trim() : v), z.string().max(max, `Keep it under ${max} characters`).transform((v) => v || null));
export const reqText = (max: number, label = "This field") => z.preprocess((v) => (typeof v === "string" ? v.trim() : v), z.string().min(1, `${label} is required`).max(max, `Keep it under ${max} characters`));
export const optNumber = (min: number, max: number, int = false) =>
  z.preprocess((v) => (v === "" || v == null ? null : Number(v)), z.number({ message: "Enter a number" }).min(min, `Minimum ${min}`).max(max, `Maximum ${max}`)
    .refine((n) => !int || Number.isInteger(n), "Enter a whole number").nullable());
export const reqNumber = (min: number, max: number, int = true) =>
  z.preprocess((v) => (v === "" || v == null ? undefined : Number(v)), z.number({ message: "Enter a number" }).min(min, `Minimum ${min}`).max(max, `Maximum ${max}`)
    .refine((n) => !int || Number.isInteger(n), "Enter a whole number"));
export const checkbox = z.preprocess((v) => v === "on" || v === "true", z.boolean());
export const httpsUrl = z.preprocess((v) => (v == null ? "" : typeof v === "string" ? v.trim() : v), z.string().max(2000).refine((v) => !v || /^https:\/\/[^\s/$.?#].[^\s]*$/i.test(v), "Use a full https:// address").transform((v) => v || null));
export const uuidOrNull = z.preprocess((v) => (v === "" ? null : v), z.uuid().nullable());

/** Parses FormData with a zod schema; throws AdminInputError with per-field messages. */
export function parseForm<T extends z.ZodTypeAny>(schema: T, formData: FormData): z.infer<T> {
  const raw: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) if (!k.startsWith("$ACTION")) raw[k] = typeof v === "string" ? v : v;
  const r = schema.safeParse(raw);
  if (r.success) return r.data;
  const fieldErrors: Record<string, string> = {};
  for (const issue of r.error.issues) {
    const key = String(issue.path[0] ?? "_");
    fieldErrors[key] ??= issue.message;
  }
  const first = Object.entries(fieldErrors)[0];
  throw new AdminInputError(Object.keys(fieldErrors).length === 1 && first ? `Check the highlighted field: ${first[1]}` : "Check the highlighted fields.", fieldErrors);
}

/** Uses the given slug or derives one from the title; validates the format. */
export function resolveSlug(slug: string | null | undefined, title: string): string {
  const s = (slug ?? "").trim() || slugify(title);
  if (!SLUG_RE.test(s) || s.length > 80) throw new AdminInputError("Check the highlighted fields.", { slug: "Use lowercase letters, numbers and single hyphens (e.g. revenue-by-branch)." });
  return s;
}

/**
 * Updates a row only if it hasn't changed since the form was loaded (optimistic concurrency).
 * Returns null on success or an ActionResult describing the conflict.
 */
export async function updateIfUnchanged(table: string, id: string, expectedUpdatedAt: string | null | undefined, payload: Record<string, unknown>): Promise<ActionResult | null> {
  const supabase = await createClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q = (supabase.from(table as any) as any).update(payload).eq("id", id);
  if (expectedUpdatedAt) q = q.eq("updated_at", expectedUpdatedAt);
  const rows = must(await q.select("id")) as { id: string }[] | null;
  if (rows?.length) return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const exists = must(await (supabase.from(table as any) as any).select("id").eq("id", id).maybeSingle());
  return exists
    ? fail("This record was changed by someone else after you opened it, so your changes weren't saved.", { conflict: true })
    : fail("This record no longer exists.");
}

/** Refuses a slug change on published content unless the admin confirmed it. */
export function guardPublishedSlug(current: { slug: string; status: string } | null, nextSlug: string, confirmed: boolean) {
  if (current && current.status === "published" && current.slug !== nextSlug && !confirmed) {
    throw new AdminInputError("Check the highlighted fields.", {
      slug: "This item is published: changing its slug breaks existing links and bookmarks. Tick “I understand” below the slug to change it anyway.",
    });
  }
}
