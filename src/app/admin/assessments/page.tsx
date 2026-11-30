import type { Metadata } from "next";

import { ContentTable } from "@/components/admin/content-table";
import { PageHeader } from "@/components/ui/page-header";
import { ENTITY_LABEL } from "@/server/admin/service";

export const metadata: Metadata = { title: ENTITY_LABEL.assessments.plural };

export default function AdminQuizzesPage() {
  return (
    <>
      <PageHeader eyebrow="Admin" title={ENTITY_LABEL.assessments.plural} description="Publish or unpublish items. Unpublished items are hidden from learners immediately." />
      <ContentTable entity="assessments" contextLabel="Attached to" />
    </>
  );
}
