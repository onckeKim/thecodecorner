import type { Metadata } from "next";
import Link from "next/link";

import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { isSupabaseConfigured } from "@/lib/env";
import { routes } from "@/lib/routes";
import { getPlatformSettings } from "@/server/admin/settings";

export const metadata: Metadata = { title: "Help & support", description: "Get help with your account, sign-in, lessons, projects and certificates." };

/**
 * Minimum support route: self-service fixes for account problems, what to include when
 * writing in, and the support address configured in Admin → Settings (never hard-coded).
 */
export default async function SupportPage() {
  const s = isSupabaseConfigured() ? await getPlatformSettings().catch(() => null) : null;
  const email = s?.supportEmail ?? "";
  return (
    <div className="site-container max-w-3xl py-12">
      <PageHeader eyebrow="Support" title="Help & support" description="Most sign-in problems can be fixed straight away. For anything else, contact the team." />

      <section aria-labelledby="account-help" className="mb-10 grid gap-3">
        <h2 id="account-help" className="text-xl">Account and sign-in</h2>
        <ul className="m-0 grid gap-2 pl-5">
          <li><b>Forgotten password:</b> <Link className="link" href={routes.forgotPassword}>reset it here</Link>. The link in the email expires after a short time; request a new one if it has.</li>
          <li><b>Confirmation email didn’t arrive:</b> check your spam folder, then <Link className="link" href={`${routes.register}?resend=`}>send it again</Link>.</li>
          <li><b>“Too many attempts”:</b> wait a few minutes before trying again. This protects your account.</li>
          <li><b>Wrong name on a certificate:</b> contact us. Certificates are reissued with the corrected name; the original stops verifying as valid.</li>
        </ul>
      </section>

      <section aria-labelledby="contact" className="grid gap-3">
        <h2 id="contact" className="text-xl">Contact the team</h2>
        {email ? (
          <p className="m-0">Email <a className="link" href={`mailto:${email}`}>{email}</a>. We reply as soon as we can.</p>
        ) : (
          <Callout variant="hint" title="Support contact coming soon.">
            A support address hasn’t been published yet. Account and sign-in fixes above work without it.
          </Callout>
        )}
        <p className="m-0 text-muted">To help us help you quickly, include:</p>
        <ul className="m-0 grid gap-1 pl-5 text-muted">
          <li>the email address you registered with (never your password);</li>
          <li>the page address and what you were trying to do;</li>
          <li>what happened, including any message shown on screen;</li>
          <li>for projects or certificates: the project name or certificate number.</li>
        </ul>
        <p className="m-0 text-sm text-muted">We will never ask for your password. Don’t send it to anyone, including us.</p>
      </section>
    </div>
  );
}
