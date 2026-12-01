import type { Metadata } from "next";
import Link from "next/link";

import { Callout } from "@/components/ui/callout";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requirePublicEnv } from "@/lib/env";
import { routes } from "@/lib/routes";
import { formatDate } from "@/lib/utils";
import { getCertificates, type CertificateView } from "@/server/achievements/service";
import { requireOnboardedViewer } from "@/server/auth/session";
import { syncMyRewards } from "@/server/rewards/service";

export const metadata: Metadata = { title: "Certificates" };

const STATUS: Record<CertificateView["status"], { label: string; tone: string }> = {
  active: { label: "Valid", tone: "var(--success)" },
  revoked: { label: "Revoked", tone: "var(--error)" },
  superseded: { label: "Replaced by a corrected certificate", tone: "var(--text-muted)" },
};

export default async function CertificatesPage() {
  const viewer = await requireOnboardedViewer();
  // Retries issuance if the path was completed but a certificate isn't there yet (idempotent).
  await syncMyRewards();
  const certificates = await getCertificates(viewer.id);
  const { siteUrl } = requirePublicEnv();

  return (
    <div className="site-container max-w-4xl py-12">
      <PageHeader
        eyebrow="Certificates"
        title="Your certificates"
        description="A certificate is issued when you complete every requirement of a learning path, including its projects and capstone."
      />
      {certificates.length ? (
        <>
          <Callout variant="hint" className="mb-6">
            Each certificate has a public verification page. Anyone with its link can see your name as printed on the certificate,
            the learning path, the completion and issue dates and the certificate number, and nothing else from your account.
          </Callout>
          <ul className="m-0 grid list-none gap-4 p-0">
            {certificates.map((c) => {
              const verifyUrl = `${siteUrl}${routes.verifyCertificate(c.verificationCode)}`;
              return (
                <li key={c.id} className="card grid gap-4" data-testid="certificate">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <span className="eyebrow">Certificate of Completion</span>
                      <h2 className="text-xl">{c.title} learning path</h2>
                      <p className="text-sm text-muted">Issued to <b className="text-ink">{c.holderName}</b></p>
                    </div>
                    <span className="tag" style={{ color: STATUS[c.status].tone }}>{STATUS[c.status].label}</span>
                  </div>
                  <dl className="m-0 grid gap-3 text-sm sm:grid-cols-3">
                    <div><dt className="text-xs text-muted">Completed</dt><dd className="m-0">{formatDate(c.completedAt)}</dd></div>
                    <div><dt className="text-xs text-muted">Issued</dt><dd className="m-0">{formatDate(c.issuedAt)}</dd></div>
                    <div><dt className="text-xs text-muted">Certificate number</dt><dd className="m-0 font-code">{c.number}</dd></div>
                  </dl>
                  {c.status === "active" ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <a className="btn btn--primary" href={routes.certificateDownload(c.id)} download>Download PDF</a>
                      <Link className="btn btn--ghost" href={routes.verifyCertificate(c.verificationCode)}>Open verification page</Link>
                    </div>
                  ) : (
                    <p className="text-sm text-muted">
                      {c.status === "revoked" ? `This certificate was revoked on ${formatDate(c.revokedAt)} and is no longer valid.` : "A corrected certificate replaced this one."}
                    </p>
                  )}
                  {c.status === "active" && (
                    <p className="break-all font-code text-xs text-subtle">Verification link: {verifyUrl}</p>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-6 text-xs text-muted">
            Certificates from The Code Corner confirm completion of our learning paths. They are not accredited qualifications.
            If a detail on your certificate is wrong, contact support and we’ll issue a corrected certificate.
          </p>
        </>
      ) : (
        <EmptyState
          title="No certificates yet"
          description="Complete every course, project and the capstone in the Data Analyst path to earn its certificate."
          action={<Link className="btn btn--primary" href={routes.dashboard}>Continue learning</Link>}
        />
      )}
    </div>
  );
}
