import type { Metadata } from "next";
import Link from "next/link";

import { ReorderList } from "@/components/admin/reorder-list";
import { PageHeader } from "@/components/ui/page-header";
import { listPaths } from "@/server/admin/curriculum";

export const metadata: Metadata = { title: "Learning paths" };

export default async function AdminPathsPage() {
  const paths = await listPaths();
  return (
    <>
      <PageHeader eyebrow="Curriculum" title="Learning paths" description="Paths group courses into a programme. Learners enrol in a path."
        actions={<Link className="btn btn--primary" href="/admin/paths/new">New learning path</Link>} />
      <ReorderList table="learning_paths" caption="Learning paths in catalogue order" empty="No learning paths yet."
        items={paths.map((p) => ({ id: p.id, label: p.title, href: `/admin/paths/${p.id}`, status: p.status, meta: `${p.courses} course${p.courses === 1 ? "" : "s"}` }))} />
    </>
  );
}
