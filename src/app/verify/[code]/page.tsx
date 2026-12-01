import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";

import { Callout } from "@/components/ui/callout";
import { isSupabaseConfigured } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { certificateDate } from "@/lib/rewards/certificate-pdf";
import { verifyCertificate, type CertificateVerification } from "@/server/achievements/service";

export const metadata: Metadata = {
  title: "Verify a certificate",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ code: string }> };

/**
 * Public certificate verification. Looks the certificate up by its 128-bit random verification
 * code (never by number or learner) and shows only the approved fields. Unknown, malformed and
 * rate-limited requests all get the same neutral answer.
 */
export default async function VerifyCertificatePage({ params }: Props) {
  const { code } = await params;
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  const limited = !rateLimit(`verify:${ip}`, 30, 60_000).ok;

  let result: CertificateVerification | null = null;
  let failed = false;
  if (!limited && isSupabaseConfigured()) {
    try {
      result = await verifyCertificate(code.toLowerCase());
    } catch {
      failed = true;
    }
  }

  return (
    <div className="site-container max-w-2xl py-12">
      <header className="section-head mb-8">
        <span className="eyebrow">Certificate verification</span>
        <h1 className="text-[clamp(1.75rem,1.3rem+2vw,2.5rem)]">The Code Corner certificate check</h1>
      </header>
      {limited ? (
        <Callout variant="error" role="alert" title="Too many checks.">Please wait a minute and try again.</Callout>
      ) : failed ? (
        <Callout variant="error" role="alert" title="We couldn’t check this certificate right now.">Please try again later.</Callout>
      ) : !result ? (
        <Callout variant="hint" role="status" title="We couldn’t verify a certificate with this link.">
          Check that the full link was copied correctly. If you were given this link by a certificate holder, ask them to share it again.
        </Callout>
      ) : (
        <Verified v={result} />
      )}
      <p className="mt-8 text-xs text-muted">
        The Code Corner issues certificates of completion for its own learning paths. They are not accredited qualifications.
        This page shows only the details needed to confirm a certificate. <Link className="link" href="/">About The Code Corner</Link>
      </p>
    </div>
  );
}

function Verified({ v }: { v: CertificateVerification }) {
  const valid = v.status === "active";
  return (
    <section className="card grid gap-5" aria-labelledby="verify-status" data-testid="verification" data-status={v.status}>
      {valid ? (
        <Callout variant="success" role="status" title="Valid certificate.">
          This certificate was issued by The Code Corner and is currently valid.
        </Callout>
      ) : (
        <Callout variant="error" role="status" title="Not valid.">
          {v.status === "revoked"
            ? `This certificate was revoked${v.revokedAt ? ` on ${certificateDate(v.revokedAt)}` : ""} and is no longer valid.`
            : "This certificate was replaced by a corrected certificate and is no longer valid."}
        </Callout>
      )}
      <h2 id="verify-status" className="sr-only">Certificate details</h2>
      <dl className="m-0 grid gap-4 sm:grid-cols-2">
        <Field label="Certificate holder" value={v.holderName} />
        <Field label="Learning path" value={v.pathTitle} />
        <Field label="Completed" value={v.completedAt ? certificateDate(v.completedAt) : "—"} />
        <Field label="Issued" value={certificateDate(v.issuedAt)} />
        <Field label="Certificate number" value={v.certificateNumber} mono />
        <Field label="Issued by" value={v.issuer} />
      </dl>
    </section>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`m-0 ${mono ? "font-code" : "font-semibold"}`}>{value}</dd>
    </div>
  );
}
