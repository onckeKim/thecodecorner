import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { requirePublicEnv } from "@/lib/env";
import { buildCertificatePdf } from "@/lib/rewards/certificate-pdf";
import { routes } from "@/lib/routes";
import { getOwnCertificate } from "@/server/achievements/service";
import { getPlatformSettings } from "@/server/admin/settings";
import { getViewer } from "@/server/auth/session";

/**
 * GET /certificates/:id/download: the signed-in learner's own certificate as a PDF.
 *
 * The record is read with the learner's session, so RLS returns it only to its owner. The PDF
 * is generated from the stored, issued snapshot (name, path, dates, number), so every download
 * of a certificate is byte-for-byte identical. No file is stored or exposed through storage.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ certificateId: string }> }) {
  const { certificateId } = await params;
  const viewer = await getViewer();
  if (!viewer) {
    return NextResponse.redirect(new URL(`${routes.login}?next=${encodeURIComponent(routes.certificates)}`, request.url), 303);
  }
  const notFound = () => new NextResponse("Certificate not found.", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!z.uuid().safeParse(certificateId).success) return notFound();

  const cert = await getOwnCertificate(viewer.id, certificateId).catch(() => null);
  if (!cert || cert.status !== "active") return notFound();

  const { siteUrl } = requirePublicEnv();
  const pdf = await buildCertificatePdf({
    holderName: cert.holderName,
    pathTitle: cert.title,
    certificateNumber: cert.number,
    completedAt: cert.completedAt ?? cert.issuedAt,
    issuedAt: cert.issuedAt,
    verificationUrl: `${siteUrl}${routes.verifyCertificate(cert.verificationCode)}`,
    status: cert.status,
    issuer: (await getPlatformSettings()).certificateIssuer,
  });
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${cert.number}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
