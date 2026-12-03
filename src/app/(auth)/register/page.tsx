import type { Metadata } from "next";

import { RegisterForm } from "@/components/auth/register-form";
import { ResendConfirmationForm } from "@/components/auth/resend-confirmation-form";
import { NotConfigured } from "@/components/ui/not-configured";
import { isSupabaseConfigured } from "@/lib/env";
import { safeNextPath } from "@/lib/routes";
import { getPlatformSettings } from "@/server/admin/settings";

export const metadata: Metadata = { title: "Create your account" };

type Props = { searchParams: Promise<{ next?: string; resend?: string }> };

export default async function RegisterPage({ searchParams }: Props) {
  const { next, resend } = await searchParams;

  if (resend !== undefined) {
    return (
      <div className="card grid gap-6 p-[clamp(1.5rem,4vw,2.25rem)]">
        <div>
          <span className="eyebrow">Confirm your email</span>
          <h1 className="mt-2 text-3xl">Resend confirmation</h1>
          <p className="mt-2 text-muted">We’ll send a new confirmation link if this address has an account waiting to be confirmed.</p>
        </div>
        <ResendConfirmationForm email={resend} showEmailField />
      </div>
    );
  }

  return (
    <div className="card grid gap-6 p-[clamp(1.5rem,4vw,2.25rem)]">
      <div>
        <span className="eyebrow">Start learning</span>
        <h1 className="mt-2 text-3xl">Create your account</h1>
        <p className="mt-2 text-muted">Free access to structured learning paths, lessons and progress tracking.</p>
      </div>
      {!isSupabaseConfigured() && <NotConfigured />}
      <RegisterForm next={next ? safeNextPath(next, "") || undefined : undefined} />
      <LegalNotice />
    </div>
  );
}

/** Shown once the reviewed Terms of Use and Privacy Policy are published (Admin → Settings). */
async function LegalNotice() {
  const s = isSupabaseConfigured() ? await getPlatformSettings().catch(() => null) : null;
  if (!s?.termsUrl && !s?.privacyPolicyUrl) return null;
  return (
    <p className="m-0 text-sm text-muted">
      By creating an account you agree to the{" "}
      {s.termsUrl ? <a className="link" href={s.termsUrl}>Terms of Use</a> : "Terms of Use"}
      {s.privacyPolicyUrl && <> and confirm you have read the <a className="link" href={s.privacyPolicyUrl}>Privacy Policy</a></>}.
    </p>
  );
}
