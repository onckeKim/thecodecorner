// Copies the pinned sql.js build (SQLite compiled to WebAssembly) from node_modules into
// public/sql so the browser worker can load it from this site. Runs before dev and build,
// so the served engine always matches the version in package.json (also used for grading).
import { copyFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
await mkdir(`${root}public/sql`, { recursive: true });
for (const f of ["sql-wasm.js", "sql-wasm.wasm"]) {
  await copyFile(`${root}node_modules/sql.js/dist/${f}`, `${root}public/sql/${f}`);
}
console.log("SQL engine synced to public/sql");
