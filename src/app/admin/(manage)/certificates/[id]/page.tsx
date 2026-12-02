import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ConfirmAction } from "@/components/admin/confirm-action";
import { Crumbs } from "@/components/admin/crumbs";
import { StatusBadge } from "@/components/admin/status-badge";
import { PageHeader } from "@/components/ui/page-header";
import { requirePublicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { reissueCertificateAction, revokeCertificateAction } from "@/server/admin/certificate-actions";

export const metadata: Metadata = { title: "Certificate" };

export default async function AdminCertificatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: c } = await supabase.from("certificates")
    .select("id, user_id, certificate_number, verification_code, holder_name, path_title, status, issued_at, completed_at, revoked_at, revocation_reason, revoked_by, replaces_certificate_id, correction_reason, corrected_by, template_version")
    .eq("id", id).maybeSingle();
  if (!c) notFound();
  const [replacedBy, replaces, people] = await Promise.all([
    supabase.from("certificates").select("id, certificate_number").eq("replaces_certificate_id", id).maybeSingle(),
    c.replaces_certificate_id ? supabase.from("certificates").select("id, certificate_number").eq("id", c.replaces_certificate_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("profiles").select("id, display_name").in("id", [c.user_id, c.revoked_by, c.corrected_by].filter(Boolean) as string[]),
  ]);
  const name = (uid: string | null) => (people.data ?? []).find((p) => p.id === uid)?.display_name ?? "—";
  const verifyUrl = `${requirePublicEnv().siteUrl}/verify/${c.verification_code}`;
  return (
    <>
      <Crumbs items={[{ href: "/admin/certificates", label: "Certificates" }, { label: c.certificate_number }]} />
      <PageHeader title={c.certificate_number} description={`${c.path_title} · issued to ${c.holder_name}`}
        actions={<a className="btn btn--ghost" href={`/admin/certificates/${c.id}/download`}>Download PDF</a>} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="card grid gap-3" aria-labelledby="det"><h2 id="det" className="text-xl">Details</h2>
          <dl className="m-0 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-muted">Status</dt><dd className="m-0"><StatusBadge status={c.status} /></dd></div>
            <div><dt className="text-muted">Learner</dt><dd className="m-0"><Link className="link" href={`/admin/learners/${c.user_id}`}>{name(c.user_id)}</Link></dd></div>
            <div><dt className="text-muted">Name on certificate</dt><dd className="m-0">{c.holder_name}</dd></div>
            <div><dt className="text-muted">Learning path</dt><dd className="m-0">{c.path_title}</dd></div>
            <div><dt className="text-muted">Completed</dt><dd className="m-0">{formatDate(c.completed_at)}</dd></div>
            <div><dt className="text-muted">Issued</dt><dd className="m-0">{formatDate(c.issued_at)}</dd></div>
            <div className="sm:col-span-2"><dt className="text-muted">Public verification</dt><dd className="m-0 break-all"><a className="link" href={verifyUrl}>{verifyUrl}</a></dd></div>
            {c.revoked_at && <div className="sm:col-span-2"><dt className="text-muted">Revoked</dt><dd className="m-0">{formatDate(c.revoked_at)} by {name(c.revoked_by)}: {c.revocation_reason} <span className="text-xs text-muted">(reason is never shown publicly)</span></dd></div>}
            {replacedBy.data && <div className="sm:col-span-2"><dt className="text-muted">Replaced by</dt><dd className="m-0"><Link className="link" href={`/admin/certificates/${replacedBy.data.id}`}>{replacedBy.data.certificate_number}</Link>{c.correction_reason ? `: ${c.correction_reason}` : ""}</dd></div>}
            {replaces.data && <div className="sm:col-span-2"><dt className="text-muted">Replaces</dt><dd className="m-0"><Link className="link" href={`/admin/certificates/${replaces.data.id}`}>{replaces.data.certificate_number}</Link> (correction by {name(c.corrected_by)}: {c.correction_reason})</dd></div>}
          </dl>
          <p className="text-xs text-muted">Certificate numbers and verification codes can&rsquo;t be edited. Corrections issue a new certificate and keep this one on record.</p>
        </section>
        {c.status === "active" ? (
          <section className="card grid content-start gap-3" aria-label="Certificate actions">
            <ConfirmAction action={reissueCertificateAction} values={{ id: c.id }} reason={{ label: "Reason for the correction", minLength: 10 }} label="Correct name and reissue"
              title="Issue a corrected certificate" consequence="A new certificate with a new number and verification link replaces this one. This certificate stays on record as replaced and no longer verifies as valid."
              extra={<div className="field"><label htmlFor="new-name">Corrected name</label><input id="new-name" name="holder_name" className="input" defaultValue={c.holder_name ?? ""} maxLength={120} required /></div>} />
            <ConfirmAction action={revokeCertificateAction} values={{ id: c.id }} reason={{ label: "Reason for revoking (kept private)", minLength: 10 }} tone="danger" label="Revoke certificate"
              title={`Revoke ${c.certificate_number}?`} consequence="Revoking this certificate will cause its public verification page to show that it is no longer valid, and the learner can no longer download it. This can't be undone." />
          </section>
        ) : <p className="text-sm text-muted">This certificate is {c.status === "revoked" ? "revoked" : "replaced"}; no further actions are available.</p>}
      </div>
    </>
  );
}
