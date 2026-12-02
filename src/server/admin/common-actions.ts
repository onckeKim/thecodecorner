"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

import { REORDER_TABLES, STATUS_ENTITIES, type ReorderTable, type StatusEntity } from "./common";
import { adminAction, fail, must, ok, type ActionResult } from "./guard";

/** Saves a new order for sibling items (admin_reorder validates siblings and audits once). */
export async function reorderAction(table: ReorderTable, ids: string[]): Promise<ActionResult> {
  return adminAction(async () => {
    const parsed = z.object({ table: z.enum(REORDER_TABLES), ids: z.array(z.uuid()).min(1).max(500) }).safeParse({ table, ids });
    if (!parsed.success) return fail("Invalid order.");
    const supabase = await createClient();
    must(await supabase.rpc("admin_reorder", { p_table: parsed.data.table, p_ids: parsed.data.ids }));
    revalidatePath("/", "layout");
    return ok("Order saved.");
  });
}

const statusSchema = z.object({
  entity: z.enum(Object.keys(STATUS_ENTITIES) as [StatusEntity, ...StatusEntity[]]),
  id: z.uuid(),
  status: z.enum(["draft", "published", "archived"]),
});

/**
 * Publish / unpublish / archive. Lessons, projects, courses, modules and paths are validated by
 * entity_publish_problems() first (clear list of problems); the database refuses invalid
 * publishing anyway (assert_publishable, assessment and SQL challenge triggers).
 */
export async function setStatusAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const parsed = statusSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return fail("Invalid request.");
    const { entity, id, status } = parsed.data;
    const supabase = await createClient();
    if (status === "published") {
      const type = entity === "path" ? "path" : entity;
      if (["path", "course", "module", "lesson", "project", "assessment", "exercise"].includes(type)) {
        const problems = must(await supabase.rpc("entity_publish_problems", { p_type: type, p_id: id })) ?? [];
        if (problems.length) return fail(`Can't publish yet: ${problems.join("; ").replace(/Question [0-9a-f-]{36}/g, "A question")}.`);
      }
    }
    const { table } = STATUS_ENTITIES[entity];
    const rows = must(await supabase.from(table).update({ status }).eq("id", id).select("id"));
    if (!rows?.length) return fail("Item not found, or you don't have permission to change it.");
    revalidatePath("/", "layout");
    return ok(status === "published" ? "Published. Learners can now see it (subject to prerequisites)." : status === "draft" ? "Moved back to draft. Learners can no longer see it." : "Archived. It's hidden from learners; their history is kept.");
  });
}

/** Hard delete, for unused drafts only (the database refuses published items or items with learner history). */
export async function deleteEntityAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const parsed = z.object({ entity: statusSchema.shape.entity, id: z.uuid(), back: z.string().regex(/^\/admin(\/[a-z0-9-]+)*(\?[a-z_]+=[0-9a-f-]+)?$/).optional() }).safeParse(Object.fromEntries(formData));
    if (!parsed.success) return fail("Invalid request.");
    const supabase = await createClient();
    const rows = must(await supabase.from(STATUS_ENTITIES[parsed.data.entity].table).delete().eq("id", parsed.data.id).select("id"));
    if (!rows?.length) return fail("Item not found, or you don't have permission to delete it.");
    revalidatePath("/", "layout");
    return ok("Deleted.", { redirectTo: parsed.data.back ?? STATUS_ENTITIES[parsed.data.entity].route });
  });
}
