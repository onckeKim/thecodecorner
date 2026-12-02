import type { Metadata } from "next";
import Link from "next/link";

import { ConfirmAction } from "@/components/admin/confirm-action";
import { Pagination, pageFrom } from "@/components/admin/pagination";
import { ResourceUpload } from "@/components/admin/resource-upload";
import { StatusBadge } from "@/components/admin/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { formatBytes } from "@/lib/curriculum/labels";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { lessonOptions } from "@/server/admin/curriculum";
import { deleteOrphanFileAction, deleteResourceAction } from "@/server/admin/resource-actions";

export const metadata: Metadata = { title: "Resources" };
const PAGE = 30;

/** All learning resources (files and links) with the lesson that uses each one, plus unattached uploads. */
export default async function AdminResourcesPage({ searchParams }: { searchParams: Promise<{ q?: string; type?: string; page?: string }> }) {
  const sp = await searchParams;
  const page = pageFrom(sp.page);
  const q = (sp.q ?? "").slice(0, 80).replace(/[%_,()]/g, " ");
  const supabase = await createClient();
  let query = supabase.from("lesson_resources").select("id, lesson_id, title, resource_type, resource_format, storage_path, external_url, file_size_bytes, created_at", { count: "exact" });
  if (q) query = query.ilike("title", `%${q}%`);
  if (sp.type && ["pdf", "spreadsheet", "csv", "dataset", "document", "image", "link", "other"].includes(sp.type)) query = query.eq("resource_format", sp.type as "pdf");
  const from = (page - 1) * PAGE;
  const [{ data: resources, count }, lessons, uploads] = await Promise.all([
    query.order("created_at", { ascending: false }).range(from, from + PAGE - 1),
    supabase.from("lessons").select("id, title, status"),
    supabase.storage.from("learning-resources").list("admin-uploads", { limit: 1000 }),
  ]);
  const lessonById = new Map((lessons.data ?? []).map((l) => [l.id, l]));
  // Unattached admin uploads (e.g. an upload that failed its check or was abandoned).
  const attached = new Set(((await supabase.from("lesson_resources").select("storage_path").like("storage_path", "admin-uploads/%")).data ?? []).map((r) => r.storage_path));
  const orphans: { path: string; size: number; created: string | null }[] = [];
  for (const folder of uploads.data ?? []) {
    if (folder.id) continue; // a file at the top level (not expected)
    const inner = await supabase.storage.from("learning-resources").list(`admin-uploads/${folder.name}`, { limit: 1000 });
    for (const f of inner.data ?? []) {
      const path = `admin-uploads/${folder.name}/${f.name}`;
      if (!attached.has(path)) orphans.push({ path, size: Number((f.metadata as { size?: number } | null)?.size ?? 0), created: f.created_at ?? null });
    }
  }
  return (
    <>
      <PageHeader eyebrow="Curriculum" title="Resource library" description="Downloadable files and links attached to lessons. Files are stored privately and offered only to learners who can open the lesson." />
      <form className="mb-4 flex flex-wrap items-end gap-3" role="search" aria-label="Find resources">
        <div className="field"><label htmlFor="f-q">Search</label><input id="f-q" name="q" className="input" defaultValue={sp.q ?? ""} placeholder="Title" /></div>
        <div className="field"><label htmlFor="f-t">Type</label>
          <select id="f-t" name="type" className="input" defaultValue={sp.type ?? ""}><option value="">Any</option>{["pdf", "spreadsheet", "csv", "dataset", "document", "image", "link"].map((t) => <option key={t} value={t}>{t}</option>)}</select></div>
        <button className="btn btn--ghost" type="submit">Search</button>
      </form>
      {resources?.length ? (
        <div className="table-wrap" tabIndex={0}>
          <table className="data">
            <caption className="sr-only">Resources</caption>
            <thead><tr><th scope="col">Title</th><th scope="col">Type</th><th scope="col">Size</th><th scope="col">Used by</th><th scope="col">Added</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {resources.map((r) => {
                const l = lessonById.get(r.lesson_id);
                return (
                  <tr key={r.id}>
                    <td className="font-body">{r.title}<span className="block break-all text-xs text-subtle">{r.storage_path ? r.storage_path.split("/").pop() : r.external_url}</span></td>
                    <td>{r.resource_type === "link" ? "link" : r.resource_format}</td>
                    <td>{formatBytes(r.file_size_bytes) ?? "—"}</td>
                    <td>{l ? <><Link className="link" href={`/admin/lessons/${l.id}`}>{l.title}</Link> <StatusBadge status={l.status} /></> : "—"}</td>
                    <td className="whitespace-nowrap text-muted">{formatDate(r.created_at)}</td>
                    <td><ConfirmAction action={deleteResourceAction} values={{ id: r.id }} label="Remove" tone="danger" title={`Remove “${r.title}”?`}
                      consequence={<>It is used by the lesson “{l?.title ?? "?"}”{l?.status === "published" ? ", which is published: learners lose the download immediately" : ""}. {r.resource_type === "file" ? "The stored file is deleted too." : ""}</>} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title={q || sp.type ? "No resources match this search" : "No resources yet"} />
      )}
      <Pagination page={page} pageSize={PAGE} total={count ?? 0} basePath="/admin/resources" params={{ q: sp.q, type: sp.type }} />

      <section className="card mt-8 grid gap-3" aria-labelledby="upload"><h2 id="upload" className="text-xl">Upload a file</h2>
        <ResourceUpload lessons={await lessonOptions()} />
      </section>

      <section className="mt-8 grid gap-3" aria-labelledby="orphans"><h2 id="orphans" className="text-xl">Unattached uploads</h2>
        {orphans.length ? (
          <ul className="m-0 grid list-none gap-2 p-0">
            {orphans.map((o) => (
              <li key={o.path} className="card flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <span className="break-all">{o.path.split("/").pop()} <span className="text-muted">· {formatBytes(o.size)}{o.created ? ` · ${formatDate(o.created)}` : ""}</span></span>
                <ConfirmAction action={deleteOrphanFileAction} values={{ path: o.path }} label="Delete file" tone="danger" title="Delete this unattached file?" consequence="No lesson uses it. The file is removed from storage." />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No unattached uploads.</p>
        )}
      </section>
    </>
  );
}
