import Link from "next/link";

import { routes } from "@/lib/routes";
import { formatDate } from "@/lib/utils";
import { ACTIVITY_LABELS, type ActivityItem } from "@/server/progress/insights";

export function RecentActivity({ items, pathSlug }: { items: ActivityItem[]; pathSlug: string }) {
  const href = (i: ActivityItem) => {
    const t = i.target;
    if (!t?.courseSlug) return null;
    if (t.moduleSlug && t.lessonSlug) return routes.lesson(pathSlug, t.courseSlug, t.moduleSlug, t.lessonSlug);
    if (t.moduleSlug) return routes.learnModule(pathSlug, t.courseSlug, t.moduleSlug);
    return routes.learnCourse(pathSlug, t.courseSlug);
  };
  return (
    <section aria-labelledby="activity-heading" className="card grid content-start gap-3">
      <h2 id="activity-heading" className="text-lg">Recent activity</h2>
      {items.length ? (
        <ul className="m-0 grid list-none gap-0 p-0">
          {items.map((item) => {
            const link = href(item);
            return (
              <li key={item.id} className="flex items-start justify-between gap-3 border-b border-line py-2.5 text-sm last:border-b-0">
                <span className="min-w-0">
                  <span className="text-muted">{ACTIVITY_LABELS[item.kind]} </span>
                  {link ? <Link className="font-medium hover:text-accent" href={link}>{item.title}</Link> : <span className="font-medium">{item.title}</span>}
                </span>
                <time className="flex-none font-code text-xs text-subtle" dateTime={item.at}>{formatDate(item.at)}</time>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted">Lessons you start and complete will appear here.</p>
      )}
    </section>
  );
}
