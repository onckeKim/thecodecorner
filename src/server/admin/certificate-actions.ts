"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

import { adminAction, fail, must, ok, type ActionResult } from "./guard";

/** Revocation and correction use the trusted Phase 9 functions (now audited); identifiers are never edited. */
export async function revokeCertificateAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const r = z.object({ id: z.uuid(), reason: z.string().trim().min(10, "Give a reason of at least 10 characters").max(1000) }).safeParse(Object.fromEntries(formData));
    if (!r.success) return fail(r.error.issues[0]?.message ?? "Invalid request.");
    const supabase = await createClient();
    must(await supabase.rpc("revoke_certificate", { p_certificate_id: r.data.id, p_reason: r.data.reason }));
    revalidatePath("/admin/certificates");
    return ok("Certificate revoked. Its public verification page now shows that it is no longer valid.");
  });
}

export async function reissueCertificateAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  return adminAction(async () => {
    const r = z.object({ id: z.uuid(), holder_name: z.string().trim().min(2, "Enter the corrected name").max(120), reason: z.string().trim().min(10, "Give a reason of at least 10 characters").max(1000) })
      .safeParse(Object.fromEntries(formData));
    if (!r.success) return fail(r.error.issues[0]?.message ?? "Invalid request.");
    const supabase = await createClient();
    const newId = must(await supabase.rpc("reissue_certificate", { p_certificate_id: r.data.id, p_holder_name: r.data.holder_name, p_reason: r.data.reason }));
    revalidatePath("/admin/certificates");
    return ok("Corrected certificate issued. The original is kept as replaced.", { redirectTo: `/admin/certificates/${newId}` });
  });
}
