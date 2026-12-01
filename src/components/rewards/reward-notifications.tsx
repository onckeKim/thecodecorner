"use client";

import { useEffect, useState } from "react";

import { Callout } from "@/components/ui/callout";
import type { RewardNotification } from "@/server/rewards/service";
import { markRewardNotificationsSeen } from "@/server/rewards/actions";

/**
 * In-platform reward messages (XP earned, achievement unlocked, level reached, course or path
 * completed, certificate ready). They are marked seen as soon as they are shown, so a refresh
 * or retry never shows the same message twice; the learner can dismiss them here.
 */
export function RewardNotifications({ items }: { items: RewardNotification[] }) {
  const [visible, setVisible] = useState(items);
  useEffect(() => {
    if (items.length) void markRewardNotificationsSeen(items.map((n) => n.id));
  }, [items]);
  if (!visible.length) return null;
  // Milestones first (achievements, levels, completions, certificates), then XP.
  const ordered = [...visible.filter((n) => n.kind !== "xp"), ...visible.filter((n) => n.kind === "xp")];
  const [first, ...rest] = ordered as [RewardNotification, ...RewardNotification[]];
  return (
    <div className="site-container pt-6" aria-live="polite" data-testid="reward-notifications">
      <Callout variant="success" title={first.title} role="status">
        {first.body && <span className="text-sm">{first.body}</span>}
        {rest.length > 0 && (
          <ul className="m-0 mt-2 grid list-none gap-1 p-0 text-sm">
            {rest.map((n) => (
              <li key={n.id}>
                <b>{n.title}</b>
                {n.body ? <span className="text-muted"> · {n.body}</span> : null}
              </li>
            ))}
          </ul>
        )}
        <div>
          <button type="button" className="btn btn--ghost btn--sm mt-3" onClick={() => setVisible([])}>Dismiss</button>
        </div>
      </Callout>
    </div>
  );
}
