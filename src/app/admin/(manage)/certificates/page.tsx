import type { Metadata } from "next";
import Link from "next/link";

import { Pagination, pageFrom } from "@/components/admin/pagination";
import { StatusBadge } from "@/components/admin/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Certificates" };
const PAGE = 25;

export default async function AdminCertificatesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const sp = await searchParams;
  const page = pageFrom(sp.page);
  const supabase = await createClient();
  let q = supabase.from("certificates").select("id, certificate_number, holder_name, path_title, status, issued_at, user_id", { count: "exact" });
  const term = (sp.q ?? "").trim().slice(0, 80).replace(/[%_,()*]/g, " ").trim();
  if (term) q = q.or(`certificate_number.ilike.%${term}%,holder_name.ilike.%${term}%`);
  if (sp.status && ["active", "revoked", "superseded"].includes(sp.status)) q = q.eq("status", sp.status as "active");
  const from = (page - 1) * PAGE;
  const { data, count } = await q.order("issued_at", { ascending: false }).range(from, from + PAGE - 1);
  return (
    <>
      <PageHeader eyebrow="People" title="Certificates" description="The certificate register. Search by certificate number or holder name." />
      <form className="mb-4 flex flex-wrap items-end gap-3" role="search" aria-label="Find certificates">
        <div className="field"><label htmlFor="f-q">Search</label><input id="f-q" name="q" className="input" defaultValue={sp.q ?? ""} placeholder="TCC-DA-… or name" /></div>
        <div className="field"><label htmlFor="f-s">Status</label><select id="f-s" name="status" className="input" defaultValue={sp.status ?? ""}><option value="">Any</option><option value="active">Active</option><option value="revoked">Revoked</option><option value="superseded">Replaced</option></select></div>
        <button className="btn btn--ghost" type="submit">Search</button>
      </form>
      {data?.length ? (
        <div className="table-wrap" tabIndex={0}>
          <table className="data"><caption className="sr-only">Certificates</caption>
            <thead><tr><th scope="col">Number</th><th scope="col">Holder</th><th scope="col">Path</th><th scope="col">Issued</th><th scope="col">Status</th></tr></thead>
            <tbody>{data.map((c) => (
              <tr key={c.id}><td className="font-code"><Link className="link" href={`/admin/certificates/${c.id}`}>{c.certificate_number}</Link></td>
                <td><Link className="link" href={`/admin/learners/${c.user_id}`}>{c.holder_name}</Link></td><td>{c.path_title}</td><td className="whitespace-nowrap">{formatDate(c.issued_at)}</td><td><StatusBadge status={c.status} /></td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : <EmptyState title={term || sp.status ? "No certificates match this search" : "No certificates issued yet"} />}
      <Pagination page={page} pageSize={PAGE} total={count ?? 0} basePath="/admin/certificates" params={{ q: sp.q, status: sp.status }} />
    </>
  );
}
