import type { Metadata } from "next";
import Link from "next/link";

import { AdminNav } from "@/components/admin/admin-nav";
import { Callout } from "@/components/ui/callout";
import { requireViewer } from "@/server/auth/session";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin · The Code Corner" }, robots: { index: false, follow: false } };

/**
 * Staff area. The role is checked here on the server (not by hiding links): administrators get
 * everything, reviewers only the review queue (the (manage) group re-checks for admin), and
 * every action and database function checks again.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer("/admin");

  if (!viewer.canReview) {
    return (
      <div className="site-container max-w-xl py-16">
        <h1 className="mb-4 text-3xl">Access denied</h1>
        <Callout variant="error" role="alert">This area is only available to administrators and reviewers.</Callout>
        <Link className="btn btn--primary mt-6" href="/dashboard">Back to your dashboard</Link>
      </div>
    );
  }

  return (
    <div className="site-container grid grid-cols-1 gap-8 py-10 lg:grid-cols-[210px_minmax(0,1fr)]">
      <aside className="min-w-0 lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:self-start lg:overflow-y-auto">
        <span className="eyebrow mb-3 block">{viewer.isAdmin ? "Admin" : "Reviewer"}</span>
        <AdminNav isAdmin={viewer.isAdmin} />
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
