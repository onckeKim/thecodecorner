import Link from "next/link";

import { Callout } from "@/components/ui/callout";
import { requireViewer } from "@/server/auth/session";

/** Everything except reviews requires the admin role (checked on the server). */
export default async function ManageLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer("/admin");
  if (!viewer.isAdmin) {
    return (
      <div className="max-w-xl">
        <h1 className="mb-4 text-3xl">Administrators only</h1>
        <Callout variant="error" role="alert">Reviewers can use the review queue. Platform administration needs the administrator role.</Callout>
        <Link className="btn btn--primary mt-6" href="/admin/reviews">Open the review queue</Link>
      </div>
    );
  }
  return children;
}
