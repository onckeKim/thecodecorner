import { formatBytes, RESOURCE_FORMAT_LABELS } from "@/lib/curriculum/labels";
import { routes } from "@/lib/routes";
import type { LessonResource } from "@/types/domain";

import { ExternalLink } from "./external-link";

/**
 * Lesson resources. Files link to the /downloads route, which checks lesson access and
 * hands out a short-lived signed URL; storage paths are never exposed to the browser.
 */
export function ResourceList({ resources, title = "Lesson resources" }: { resources: LessonResource[]; title?: string }) {
  if (!resources.length) return null;
  return (
    <section aria-label={title} className="grid gap-3">
      <h3 className="text-base">{title}</h3>
      <ul className="m-0 grid list-none gap-2 p-0">
        {resources.map((r) => {
          const meta = [RESOURCE_FORMAT_LABELS[r.format], formatBytes(r.sizeBytes)].filter(Boolean).join(" · ");
          return (
            <li key={r.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-ink">{r.title}</span>
                {r.description && <span className="block text-sm text-muted">{r.description}</span>}
                <span className="mt-1 block font-code text-xs text-subtle">{meta}</span>
              </span>
              {r.kind === "link" && r.externalUrl ? (
                <ExternalLink className="btn btn--ghost btn--sm" href={r.externalUrl}>Open link</ExternalLink>
              ) : (
                <a className="btn btn--ghost btn--sm" href={routes.download(r.id)} download>
                  Download<span className="sr-only"> {r.title}</span>
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
