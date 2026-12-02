"use client";

import { SubmitButton } from "@/components/ui/submit-button";
import { saveSettingsAction } from "@/server/admin/settings-actions";
import type { PlatformSettings } from "@/server/admin/settings";

import { AdminForm, CheckboxField, SelectField, TextField } from "./admin-form";

export function SettingsForm({ s, timezones }: { s: PlatformSettings; timezones: string[] }) {
  return (
    <AdminForm action={saveSettingsAction}>
      <CheckboxField name="enforce_prerequisites" label="Enforce course prerequisites" defaultChecked={s.enforcePrerequisites}
        hint="When off, every published course is unlocked for every learner. Administrators always bypass locks." />
      <SelectField name="reward_timezone" label="Reward time zone" defaultValue={s.rewardTimezone} options={timezones.map((t) => ({ value: t, label: t }))}
        hint="Turns activity into calendar days for streaks and weekly activity. Changing it affects how future days are counted." />
      <TextField name="certificate_issuer_name" label="Certificate issuer name" defaultValue={s.certificateIssuer} maxLength={120}
        hint="Shown on certificates and the public verification page. Don't claim accreditation or endorsement you don't have." />
      <TextField name="support_email" label="Support email (optional)" type="email" defaultValue={s.supportEmail} maxLength={200} />
      <div><SubmitButton pendingLabel="Saving…">Save settings</SubmitButton></div>
    </AdminForm>
  );
}
