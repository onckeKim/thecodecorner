"use server";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { isPlainText, matchesSignature } from "@/lib/projects/files";
import { createClient } from "@/lib/supabase/server";

import { RESOURCE_TYPES } from "./resource-types";
import { adminAction, fail, must, ok, one, type ActionResult } from "./guard";

const BUCKET = "learning-resources";
const MAX_BYTES = 50 * 1024 * 1024;

const extOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name.trim())?.[1]?.toLowerCase() ?? "";
const safeName = (name: string) => name.normalize("NFKD").replace(/[^\w.\- ]+/g, "").replace(/\s+/g, "-").slice(-80) || "file";

/**
 * Step 1 of an admin upload: validates the file name, type and size and returns a one-time
 * signed upload URL for a server-chosen path (admins may write to the private bucket; the
 * bucket also enforces its size limit and MIME list). Nothing is attached to a lesson yet.
 */
export async function requestResourceUploadAction(input: { lessonId: string; filename: string; size: number }): Promise<ActionResult> {
  return adminAction(async () => {
    const p = z.object({ lessonId: z.uuid(), filename: z.string().min(1).max(200), size: z.number().int().positive() }).safeParse(input);
    if (!p.success) return fail("Invalid upload request.");
    const ext = extOf(p.data.filename);
    const type = RESOURCE_TYPES[ext];
    if (!type) return fail(`.${ext || "?"} files aren't accepted. Allowed: ${Object.keys(RESOURCE_TYPES).map((e) => `.${e}`).join(", ")}.`);
    if (p.data.size > MAX_BYTES) return fail("Files must be 50 MB or smaller.");
    const supabase = await createClient();
    one(await supabase.from("lessons").select("id").eq("id", p.data.lessonId).maybeSingle());
    const path = `admin-uploads/${p.data.lessonId}/${randomUUID()}-${safeName(p.data.filename)}`;
    const signed = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
    if (signed.error || !signed.data) return fail("The upload couldn't be prepared. Please try again.");
    return ok("Ready to upload.", { data: { path, url: signed.data.signedUrl, mime: type.mime } });
  });
}

/**
 * Step 2: after the browser uploaded the file, checks the stored object (size, and the first
 * bytes against the declared type, so a renamed executable isn't accepted) and attaches it to
 * the lesson. Files that fail the check are removed. Uploads are never executed or rendered
 * as HTML; they are not malware-scanned (stated in the admin UI).
 */
export async function registerResourceAction(input: { lessonId: string; path: string; title: string; description?: string }): Promise<ActionResult> {
  return adminAction(async () => {
    const p = z.object({ lessonId: z.uuid(), path: z.string().max(400), title: z.string().trim().min(1, "Give the resource a title").max(160), description: z.string().trim().max(500).optional() }).safeParse(input);
    if (!p.success) return fail(p.error.issues[0]?.message ?? "Invalid request.");
    if (!p.data.path.startsWith(`admin-uploads/${p.data.lessonId}/`) || p.data.path.includes("..")) return fail("Invalid file path.");
    const supabase = await createClient();
    const storage = supabase.storage.from(BUCKET);
    const folder = p.data.path.slice(0, p.data.path.lastIndexOf("/"));
    const file = p.data.path.slice(p.data.path.lastIndexOf("/") + 1);
    const listed = await storage.list(folder, { search: file, limit: 5 });
    const obj = listed.data?.find((o) => o.name === file);
    if (!obj) return fail("The uploaded file wasn't found. Upload it again.");
    const size = Number((obj.metadata as { size?: number } | null)?.size ?? 0);
    const ext = extOf(file);
    const type = RESOURCE_TYPES[ext];
    const reject = async (msg: string) => {
      await storage.remove([p.data.path]);
      return fail(msg);
    };
    if (!type) return reject("This file type isn't accepted.");
    if (!size || size > MAX_BYTES) return reject("The file is empty or larger than 50 MB.");
    const signed = await storage.createSignedUrl(p.data.path, 60);
    if (signed.error || !signed.data) return reject("The uploaded file couldn't be checked.");
    const head = await fetch(signed.data.signedUrl, { headers: { Range: "bytes=0-4095" } });
    const bytes = new Uint8Array(await head.arrayBuffer()).slice(0, 4096);
    const valid = type.magic ? matchesSignature(bytes, type.magic) : type.text ? isPlainText(bytes) : true;
    if (!valid) return reject(`The file's contents don't match a .${ext} file, so it was removed.`);
    must(await supabase.from("lesson_resources").insert({
      lesson_id: p.data.lessonId, title: p.data.title, description: p.data.description || null, resource_type: "file", resource_format: type.format,
      storage_path: p.data.path, mime_type: type.mime, file_size_bytes: size, sort_order: 1000,
    }).select("id"));
    revalidatePath("/", "layout");
    return ok(`“${p.data.title}” uploaded and attached.`);
  });
}

const linkSchema = z.object({
  lesson_id: z.uuid(),
  title: z.string().trim().min(1, "Give the link a title").max(160),
  external_url: z.string().trim().max(2000).refine((v) => /^https:\/\/[^\s]+$/i.test(v), "Use a full https:// address"),
  description: z.string().trim().max(500).optional(),
});

export async function addLinkResourceAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const r = linkSchema.safeParse(Object.fromEntries(formData));
    if (!r.success) return fail(r.error.issues[0]?.message ?? "Check the link.");
    const supabase = await createClient();
    must(await supabase.from("lesson_resources").insert({ lesson_id: r.data.lesson_id, title: r.data.title, external_url: r.data.external_url, description: r.data.description || null,
      resource_type: "link", resource_format: "link", sort_order: 1000 }).select("id"));
    revalidatePath("/", "layout");
    return ok("Link added.");
  });
}

/** Removes a resource (and its stored file). The confirmation dialog states where it is used. */
export async function deleteResourceAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const id = z.uuid().parse(formData.get("id"));
    const supabase = await createClient();
    const res = one(await supabase.from("lesson_resources").select("id, storage_path, lesson_id").eq("id", id).maybeSingle());
    const lesson = one(await supabase.from("lessons").select("status, content").eq("id", res.lesson_id).single());
    const others = must(await supabase.from("lesson_resources").select("id", { count: "exact" }).eq("lesson_id", res.lesson_id).neq("id", id));
    const usesBlock = Array.isArray(lesson.content) && (lesson.content as { type?: string }[]).some((b) => b?.type === "resources");
    if (lesson.status === "published" && usesBlock && !others?.length) {
      return fail("This is the only download of a published lesson that shows a downloads section. Add another resource, remove the downloads block, or unpublish the lesson first.");
    }
    must(await supabase.from("lesson_resources").delete().eq("id", id).select("id"));
    if (res.storage_path) await supabase.storage.from(BUCKET).remove([res.storage_path]);
    revalidatePath("/", "layout");
    return ok("Resource removed.");
  });
}

/** Removes an uploaded file that no lesson uses (e.g. an abandoned upload). */
export async function deleteOrphanFileAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const path = z.string().min(3).max(400).refine((v) => !v.includes("..")).parse(formData.get("path"));
    const supabase = await createClient();
    const used = must(await supabase.from("lesson_resources").select("id").eq("storage_path", path));
    if (used?.length) return fail("This file is attached to a lesson. Remove it from the lesson instead.");
    const r = await supabase.storage.from(BUCKET).remove([path]);
    if (r.error) return fail("The file couldn't be removed.");
    must(await supabase.rpc("admin_log_action", { p_action: "storage.file_deleted", p_entity_type: "storage", p_entity_id: path, p_entity_label: path.split("/").pop() ?? path }));
    return ok("File removed.");
  });
}
