import type { Metadata } from "next";

import { SettingsForm } from "@/components/admin/settings-form";
import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { getPlatformSettings } from "@/server/admin/settings";

export const metadata: Metadata = { title: "Settings" };

export default async function AdminSettingsPage() {
  const s = await getPlatformSettings();
  const tz = Intl.supportedValuesOf("timeZone");
  return (
    <>
      <PageHeader eyebrow="Platform" title="Settings" description="Platform-wide, non-secret configuration. Every change is recorded in the audit log." />
      <div className="card max-w-2xl"><SettingsForm s={s} timezones={tz.includes(s.rewardTimezone) ? tz : [s.rewardTimezone, ...tz]} /></div>
      <Callout variant="hint" className="mt-6 max-w-2xl">
        Secrets (Supabase keys, the SQL grading secret) are environment variables in your hosting settings. They are never stored in or shown by the admin area.
      </Callout>
    </>
  );
}
