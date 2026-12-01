import { RewardNotifications } from "@/components/rewards/reward-notifications";
import { requireOnboardedViewer } from "@/server/auth/session";
import { getUnseenNotifications } from "@/server/rewards/service";

/**
 * Every route in this group requires a signed-in learner who has finished onboarding
 * (administrators are exempt). The proxy already redirects signed-out visitors; this
 * server-side check is the authoritative one, and each page repeats it for its own data.
 * Unseen reward messages (XP, badges, levels, completions) are shown once at the top.
 */
export default async function LearnerLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireOnboardedViewer();
  const notifications = await getUnseenNotifications(viewer.id);
  return (
    <>
      {notifications.length > 0 && <RewardNotifications key={notifications.map((n) => n.id).join()} items={notifications} />}
      {children}
    </>
  );
}
