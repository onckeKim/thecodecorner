import type { Metadata } from "next";
import Link from "next/link";

import { Pagination, pageFrom } from "@/components/admin/pagination";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { formatDate } from "@/lib/utils";
import { searchLearners } from "@/server/admin/learners";

export const metadata: Metadata = { title: "Learners" };
const PAGE = 25;

export default async function AdminLearnersPage({ searchParams }: { searchParams: Promise<{ q?: string; enrolment?: string; role?: string; page?: string }> }) {
  const sp = await searchParams;
  const page = pageFrom(sp.page);
  const { learners, total } = await searchLearners({ q: sp.q, enrolment: sp.enrolment, role: sp.role, page, pageSize: PAGE });
  return (
    <>
      <PageHeader eyebrow="People" title="Learners" description="Search by name, email or learner id. Learner records are for platform administration only." />
      <form className="mb-4 flex flex-wrap items-end gap-3" role="search" aria-label="Find learners">
        <div className="field"><label htmlFor="f-q">Search</label><input id="f-q" name="q" className="input" defaultValue={sp.q ?? ""} placeholder="Name, email or id" /></div>
        <div className="field"><label htmlFor="f-e">Enrolment</label>
          <select id="f-e" name="enrolment" className="input" defaultValue={sp.enrolment ?? ""}><option value="">Any</option><option value="active">Active</option><option value="completed">Completed path</option><option value="withdrawn">Withdrawn</option><option value="none">Not enrolled</option></select></div>
        <div className="field"><label htmlFor="f-r">Role</label>
          <select id="f-r" name="role" className="input" defaultValue={sp.role ?? ""}><option value="">Anyone</option><option value="admin">Administrators</option><option value="reviewer">Reviewers</option></select></div>
        <button className="btn btn--ghost" type="submit">Search</button>
      </form>
      {learners.length ? (
        <div className="table-wrap" tabIndex={0}>
          <table className="data">
            <caption className="sr-only">Learners</caption>
            <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Enrolments</th><th scope="col">Onboarded</th><th scope="col">Joined</th></tr></thead>
            <tbody>
              {learners.map((l) => (
                <tr key={l.id}>
                  <td className="font-body font-medium"><Link className="link" href={`/admin/learners/${l.id}`}>{l.name}</Link>{l.roles.map((r) => <span key={r} className="level level--hard ml-2">{r}</span>)}</td>
                  <td className="text-muted">{l.email}</td>
                  <td>{l.enrolments.join(", ") || "—"}</td>
                  <td>{l.onboarding_completed ? "Yes" : "No"}</td>
                  <td className="whitespace-nowrap text-muted">{formatDate(l.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title={sp.q || sp.enrolment || sp.role ? "No learners match this search" : "No learners yet"} />
      )}
      <Pagination page={page} pageSize={PAGE} total={total} basePath="/admin/learners" params={{ q: sp.q, enrolment: sp.enrolment, role: sp.role }} />
    </>
  );
}
