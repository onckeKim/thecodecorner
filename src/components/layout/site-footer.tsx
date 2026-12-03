import Link from "next/link";

import { isSupabaseConfigured } from "@/lib/env";
import { routes } from "@/lib/routes";
import { getPlatformSettings, type PlatformSettings } from "@/server/admin/settings";

async function settings(): Promise<PlatformSettings | null> {
  if (!isSupabaseConfigured()) return null;
  return getPlatformSettings().catch(() => null);
}

export async function SiteFooter() {
  // Legal links appear only once the reviewed documents are published and configured
  // (Admin → Settings); nothing is linked to placeholder text.
  const s = await settings();
  return (
    <footer className="border-t border-line py-8 font-code text-[0.8rem] text-subtle">
      <div className="site-container flex flex-wrap justify-between gap-4">
        <span>© {new Date().getFullYear()} The Code Corner</span>
        <nav aria-label="Footer" className="flex flex-wrap gap-5">
          <Link className="hover:text-accent" href={routes.paths}>Learning paths</Link>
          <Link className="hover:text-accent" href={routes.learn}>Learn</Link>
          <Link className="hover:text-accent" href="/support">Help &amp; support</Link>
          {s?.privacyPolicyUrl && <a className="hover:text-accent" href={s.privacyPolicyUrl}>Privacy Policy</a>}
          {s?.termsUrl && <a className="hover:text-accent" href={s.termsUrl}>Terms of Use</a>}
        </nav>
      </div>
    </footer>
  );
}
