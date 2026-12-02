import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { requirePublicEnv } from "@/lib/env";
import { buildCertificatePdf } from "@/lib/rewards/certificate-pdf";
import { createClient } from "@/lib/supabase/server";
import { getPlatformSettings } from "@/server/admin/settings";
import { getViewer } from "@/server/auth/session";

/** Admin download of any certificate (revoked/replaced ones carry a NOT VALID watermark). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await getViewer();
  if (!viewer?.isAdmin || !z.uuid().safeParse(id).success) return new NextResponse("Not found.", { status: 404 });
  const supabase = await createClient();
  const { data: c } = await supabase.from("certificates").select("certificate_number, verification_code, holder_name, path_title, status, issued_at, completed_at").eq("id", id).maybeSingle();
  if (!c) return new NextResponse("Not found.", { status: 404 });
  const pdf = await buildCertificatePdf({
    holderName: c.holder_name ?? "", pathTitle: c.path_title ?? "", certificateNumber: c.certificate_number, completedAt: c.completed_at ?? c.issued_at, issuedAt: c.issued_at,
    verificationUrl: `${requirePublicEnv().siteUrl}/verify/${c.verification_code}`, status: c.status, issuer: (await getPlatformSettings()).certificateIssuer,
  });
  return new NextResponse(Buffer.from(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${c.certificate_number}.pdf"`, "Cache-Control": "private, no-store" } });
}
