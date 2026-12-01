// Builds the Phase 7 practical-project datasets and their database metadata.
//
//   npm run content:projects
//
// Outputs (generated, do not edit by hand):
//   supabase/dev/resources/projects/…           the learner download files (.xlsx, .csv)
//   supabase/dev/resources/projects/manifest.json  files to upload (scripts/upload-dev-resources.mjs)
//   supabase/dev/resources/projects/content.json   everything above, for scripts/push-project-content.mjs
//   supabase/seed_project_data.sql              lesson resources (with sizes), data dictionaries and
//                                               the admin-only reviewer guides. Run after seed_projects.sql.
//
// Datasets are synthetic and deterministic: rebuilding produces byte-identical files.
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { MZANSI_DICTIONARY, mzansiRetail, mzansiReviewGuide, UBUNTU_DICTIONARY, ubuntuLogistics, ubuntuReviewGuide } from "./project-content/datasets.mjs";
import { CAPSTONE_DICTIONARY, CAPSTONE_VERSION, capstoneReviewGuide, mzansiCommerce, toSqlite } from "./project-content/capstone.mjs";
import { xlsx } from "./project-content/xlsx.mjs";
import { createRequire } from "node:module";

const root = fileURLToPath(new URL("..", import.meta.url));
const outDir = `${root}supabase/dev/resources/projects`;
await mkdir(`${outDir}/ubuntu-logistics`, { recursive: true });
await mkdir(`${outDir}/mzansi-commerce`, { recursive: true });
const q = (v) => (v === null || v === undefined ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const csv = ({ header, rows }) =>
  [header, ...rows].map((r) => r.map((v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))).join(",")).join("\r\n") + "\r\n";

const resources = [];
async function emit(local, storagePath, data, meta) {
  await writeFile(`${outDir}/${local}`, data);
  resources.push({ local: `supabase/dev/resources/projects/${local}`, path: storagePath, size: data.length, sha256: createHash("sha256").update(data).digest("hex"), ...meta });
}

// Mzansi Retail ---------------------------------------------------------------------------------
const mz = mzansiRetail();
const book = xlsx(
  [
    { name: "Transactions", header: mz.header, rows: mz.rows, widths: [13, 15, 10, 24, 15, 12, 17, 11, 26, 17, 9, 10, 9, 11, 15] },
    {
      name: "About this data", header: ["Mzansi Retail: transaction extract"], widths: [100],
      rows: [
        ["Synthetic training data created by The Code Corner. All branches, customers and products are fictional."],
        ["Period: 1 January 2025 to 31 December 2025. Currency: South African rand (ZAR), VAT inclusive."],
        ["The extract comes straight from the till system and has not been cleaned. Check it carefully before you analyse it."],
        ["Column definitions are in the project brief (Data dictionary)."],
      ],
    },
  ],
  { title: "Mzansi Retail sales 2025" },
);
await emit("mzansi-retail-sales-2025.xlsx", "data-analyst/projects/mzansi-retail/mzansi-retail-sales-2025.xlsx", book, {
  lesson: "mzansi-retail-sales-analysis", title: "Mzansi Retail sales dataset (2025)", format: "spreadsheet",
  mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  description: `Raw transaction extract for the project: ${mz.rows.length.toLocaleString("en-ZA")} rows, one sheet. Synthetic data.`, sort: 1,
});
console.log(`mzansi retail: ${mz.rows.length} rows (${mz.issues.duplicates.length} duplicates), ${book.length} bytes`);

// Ubuntu Logistics ------------------------------------------------------------------------------
const ul = ubuntuLogistics();
let sort = 1;
for (const [name, table] of Object.entries(ul.files)) {
  const data = Buffer.from(csv(table), "utf8");
  await emit(`ubuntu-logistics/${name}`, `data-analyst/projects/ubuntu-logistics/${name}`, data, {
    lesson: "ubuntu-logistics-operations-dashboard", title: `Ubuntu Logistics: ${name}`, format: "csv", mime: "text/csv",
    description: `${table.rows.length.toLocaleString("en-ZA")} rows. Synthetic data.`, sort: sort++,
  });
  console.log(`ubuntu logistics ${name}: ${table.rows.length} rows, ${data.length} bytes`);
}

// Mzansi Commerce capstone --------------------------------------------------------------------------
const cap = mzansiCommerce();
const CAP_DESC = {
  "sales.csv": "Sales transactions, Jan–Dec 2025", "customers.csv": "Customers (anonymised, no personal details)", "products.csv": "Product catalogue",
  "branches.csv": "Branches and the online fulfilment centre", "returns.csv": "Product returns",
};
let capSort = 1;
for (const [name, table] of Object.entries(cap.files)) {
  const data = Buffer.from(csv(table), "utf8");
  await emit(`mzansi-commerce/${name}`, `data-analyst/capstone/${CAPSTONE_VERSION}/${name}`, data, {
    lesson: "mzansi-commerce-capstone", title: `Mzansi Commerce: ${name}`, format: "csv", mime: "text/csv",
    description: `${CAP_DESC[name]}. ${table.rows.length.toLocaleString("en-ZA")} rows. Synthetic data.`, sort: capSort++,
  });
  console.log(`mzansi commerce ${name}: ${table.rows.length} rows, ${data.length} bytes`);
}
{
  const initSqlJs = createRequire(import.meta.url)("sql.js/dist/sql-wasm-inline.js");
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.exec(toSqlite(cap.files));
  const bytes = Buffer.from(db.export());
  db.close();
  await emit("mzansi-commerce/mzansi-commerce-v1.sqlite", `data-analyst/capstone/${CAPSTONE_VERSION}/mzansi-commerce-v1.sqlite`, bytes, {
    lesson: "mzansi-commerce-capstone", title: "Mzansi Commerce: SQLite database", format: "dataset", mime: "application/vnd.sqlite3",
    description: "The same five tables as a SQLite database for your SQL analysis. Open it in a SQLite tool such as DB Browser for SQLite. Raw data: not cleaned.", sort: capSort++,
  });
  console.log(`mzansi commerce sqlite: ${bytes.length} bytes`);
}

// Manifest for the uploader ---------------------------------------------------------------------
await writeFile(`${outDir}/manifest.json`, JSON.stringify(resources.map(({ local, path, mime, size, sha256 }) => ({ local, path, type: mime, size, sha256 })), null, 1) + "\n");

// Seed SQL --------------------------------------------------------------------------------------
const lessonSel = (slug) => `(select id from public.lessons where slug = ${q(slug)})`;
const projectSel = (slug) => `(select id from public.projects where slug = ${q(slug)})`;
const out = [
  "-- =============================================================================",
  "-- Generated by scripts/build-project-content.mjs (npm run content:projects). Do not edit by hand.",
  "-- Project dataset downloads (lesson resources), data dictionaries and the admin-only",
  "-- reviewer guides. Run after seed_projects.sql. Safe to re-run.",
  "-- =============================================================================",
  "",
];
for (const r of resources) {
  out.push(
    `update public.lesson_resources set title = ${q(r.title)}, description = ${q(r.description)}, resource_format = ${q(r.format)}, mime_type = ${q(r.mime)}, file_size_bytes = ${r.size}, sort_order = ${r.sort}
 where storage_path = ${q(r.path)};`,
    `insert into public.lesson_resources (lesson_id, title, description, resource_type, resource_format, storage_path, mime_type, file_size_bytes, sort_order, created_by)
select ${lessonSel(r.lesson)}, ${q(r.title)}, ${q(r.description)}, 'file', ${q(r.format)}, ${q(r.path)}, ${q(r.mime)}, ${r.size}, ${r.sort}, null
where not exists (select 1 from public.lesson_resources where storage_path = ${q(r.path)});`,
  );
}
out.push("");
out.push(`update public.projects set data_dictionary = ${q(JSON.stringify(MZANSI_DICTIONARY))}::jsonb where slug = 'mzansi-retail-sales-analysis';`);
out.push(`update public.projects set data_dictionary = ${q(JSON.stringify(UBUNTU_DICTIONARY))}::jsonb where slug = 'ubuntu-logistics-operations-dashboard';`);
out.push(`update public.projects set data_dictionary = ${q(JSON.stringify(CAPSTONE_DICTIONARY))}::jsonb where slug = 'mzansi-commerce-capstone';`);
out.push("");
for (const [slug, notes] of [["mzansi-retail-sales-analysis", mzansiReviewGuide(mz)], ["ubuntu-logistics-operations-dashboard", ubuntuReviewGuide(ul)], ["mzansi-commerce-capstone", capstoneReviewGuide(cap)]]) {
  out.push(`insert into public.project_review_guides (project_id, notes) select ${projectSel(slug)}, ${q(notes)}
on conflict (project_id) do update set notes = excluded.notes;`);
}
await writeFile(`${root}supabase/seed_project_data.sql`, out.join("\n") + "\n");

// Same content as JSON for scripts/push-project-content.mjs (deploys through the API as an admin).
await writeFile(
  `${outDir}/content.json`,
  JSON.stringify(
    {
      resources: resources.map(({ local, path, size, sha256, lesson, title, description, format, mime, sort }) => ({ local, path, size, sha256, lesson, title, description, format, mime, sort })),
      dictionaries: { "mzansi-retail-sales-analysis": MZANSI_DICTIONARY, "ubuntu-logistics-operations-dashboard": UBUNTU_DICTIONARY, "mzansi-commerce-capstone": CAPSTONE_DICTIONARY },
      guides: { "mzansi-retail-sales-analysis": mzansiReviewGuide(mz), "ubuntu-logistics-operations-dashboard": ubuntuReviewGuide(ul), "mzansi-commerce-capstone": capstoneReviewGuide(cap) },
    },
    null,
    1,
  ) + "\n",
);
console.log(`wrote ${resources.length} resources and 3 reviewer guides to supabase/seed_project_data.sql`);
