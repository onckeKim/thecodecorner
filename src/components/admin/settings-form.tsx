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
      <TextField name="support_email" label="Support email" type="email" defaultValue={s.supportEmail} maxLength={200}
        hint="Shown on the Support page, in the footer and on sign-in help. Leave empty until a monitored address exists." />
      <TextField name="privacy_policy_url" label="Privacy Policy address (https)" defaultValue={s.privacyPolicyUrl} maxLength={500}
        hint="Linked from the footer and the registration form once set. Publish the reviewed policy first." />
      <TextField name="terms_url" label="Terms of Use address (https)" defaultValue={s.termsUrl} maxLength={500}
        hint="Linked from the footer and the registration form once set." />
      <SelectField name="deployment_environment" label="Environment" defaultValue={s.deploymentEnvironment}
        options={[{ value: "development", label: "Development" }, { value: "staging", label: "Staging" }, { value: "production", label: "Production" }]}
        hint="Production blocks the demo and test-account scripts from running against this database." />
      <div><SubmitButton pendingLabel="Saving…">Save settings</SubmitButton></div>
    </AdminForm>
  );
}
