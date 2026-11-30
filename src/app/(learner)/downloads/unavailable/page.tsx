import type { Metadata } from "next";
import Link from "next/link";

import { Callout } from "@/components/ui/callout";
import { routes } from "@/lib/routes";

export const metadata: Metadata = { title: "Resource unavailable" };

const MESSAGES = {
  locked: {
    title: "This resource is locked.",
    body: "It belongs to a lesson you can’t open yet. Complete the earlier course to unlock it.",
  },
  missing: {
    title: "This resource isn’t available.",
    body: "It may have been moved or removed, or the link is incomplete.",
  },
  error: {
    title: "We couldn’t prepare your download.",
    body: "Something went wrong on our side. Please try again in a moment.",
  },
} as const;

type Props = { searchParams: Promise<{ reason?: string }> };

export default async function ResourceUnavailablePage({ searchParams }: Props) {
  const { reason } = await searchParams;
  const msg = MESSAGES[reason === "locked" || reason === "error" ? reason : "missing"];
  return (
    <div className="site-container max-w-2xl py-16">
      <h1 className="mb-6 text-[clamp(1.6rem,1.2rem+1.6vw,2.2rem)]">Download unavailable</h1>
      <Callout variant={reason === "error" ? "error" : "hint"} title={msg.title} role="status">
        {msg.body}
      </Callout>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link className="btn btn--primary" href={routes.dashboard}>Go to your dashboard</Link>
        <Link className="btn btn--ghost" href={routes.learn}>Browse learning paths</Link>
      </div>
    </div>
  );
}
