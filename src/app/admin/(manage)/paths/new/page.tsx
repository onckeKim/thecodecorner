import type { Metadata } from "next";

import { Crumbs } from "@/components/admin/crumbs";
import { PathForm } from "@/components/admin/curriculum-forms";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "New learning path" };

export default function NewPathPage() {
  return (
    <>
      <Crumbs items={[{ href: "/admin/paths", label: "Learning paths" }, { label: "New" }]} />
      <PageHeader title="New learning path" description="New paths start as drafts, hidden from learners until published." />
      <div className="card"><PathForm /></div>
    </>
  );
}
