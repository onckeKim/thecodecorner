"use client";

import { deleteEntityAction, setStatusAction } from "@/server/admin/common-actions";
import type { StatusEntity } from "@/server/admin/common";

import { ConfirmAction } from "./confirm-action";
import { StatusBadge } from "./status-badge";

/**
 * Publish / unpublish / archive / delete for one item. Publishing is blocked (and explained)
 * while validation problems remain; the server re-validates. Consequential actions state the
 * specific effect, including dependants (e.g. "12 learners have progress in this lesson").
 */
export function StatusControls({
  entity, id, status, label, problems = [], dependants = [], historyCount = 0, back,
}: {
  entity: StatusEntity; id: string; status: string; label: string; problems?: string[]; dependants?: string[]; historyCount?: number; back?: string;
}) {
  const deps = dependants.length ? <ul className="mt-2 list-disc pl-5">{dependants.map((d) => <li key={d}>{d}</li>)}</ul> : null;
  return (
    <section aria-label="Publishing" className="card grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">Status:</span>
        <StatusBadge status={status} />
      </div>
      {problems.length > 0 && status !== "archived" && (
        <div role="status" className="callout callout--error text-sm">
          <strong>{status === "published" ? "Configuration issues:" : "Fix before publishing:"}</strong>
          <ul className="mt-1 list-disc pl-5">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {status !== "published" && (
          <ConfirmAction action={setStatusAction} values={{ entity, id, status: "published" }} label="Publish" disabled={problems.length > 0}
            title={`Publish “${label}”?`} consequence={<>Learners will be able to see it (subject to prerequisites, and only if its parent course and path are published too).</>} />
        )}
        {status === "published" && (
          <ConfirmAction action={setStatusAction} values={{ entity, id, status: "draft" }} label="Unpublish" tone="danger"
            title={`Unpublish “${label}”?`} consequence={<>Learners will no longer see it. Their progress and history are kept, and it can be published again.{deps}</>} />
        )}
        {status !== "archived" && (
          <ConfirmAction action={setStatusAction} values={{ entity, id, status: "archived" }} label="Archive" tone="danger"
            title={`Archive “${label}”?`} consequence={<>It will be hidden from learners and from new activity. Learner history stays on record. You can move it back to draft later.{deps}</>} />
        )}
        {status === "archived" && (
          <ConfirmAction action={setStatusAction} values={{ entity, id, status: "draft" }} label="Restore to draft" direct title="" consequence="" />
        )}
        {status !== "published" && historyCount === 0 && (
          <ConfirmAction action={deleteEntityAction} values={{ entity, id, ...(back ? { back } : {}) }} label="Delete" tone="danger" confirmLabel="Delete permanently"
            title={`Delete “${label}” permanently?`} consequence={<>This removes the {entity} and everything inside it. It can&rsquo;t be undone. Only unused drafts can be deleted; anything with learner activity must be archived instead.{deps}</>} />
        )}
      </div>
      {historyCount > 0 && <p className="text-xs text-muted">Can&rsquo;t be deleted: {historyCount} learner record{historyCount === 1 ? "" : "s"} depend{historyCount === 1 ? "s" : ""} on it. Archive it instead.</p>}
    </section>
  );
}
