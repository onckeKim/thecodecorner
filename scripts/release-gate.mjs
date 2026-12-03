// Runs the release-gate suite in order and stops at the first failing stage.
//
//   npm run test:release
//
// Stages (each must pass before Phase 12 / any production release):
//   1. TypeScript                     npm run typecheck
//   2. Lint                           npm run lint
//   3. Unit tests                     npm test   (scoring, progress, SQL sandbox attacks, CSP, logging…)
//   4. Database security suite        npm run test:db   (needs PGHOST/PGPORT/PGUSER for a throwaway PostgreSQL)
//   5. API gate (staging)             tests/release-gate/api-gate.mjs   (needs GATE_PASSWORD + staging Supabase env)
//   6. Application gate (staging)     tests/release-gate/app-gate.mjs   (also needs GATE_BASE_URL of a running build)
//
// Stages 4–6 are skipped, and reported as SKIPPED, when their environment isn't set. A release
// is only ready when all six ran and passed: SKIPPED never counts as passed.
import { spawnSync } from "node:child_process";

const env = process.env;
const stages = [
  { name: "TypeScript", cmd: "npm", args: ["run", "-s", "typecheck"] },
  { name: "Lint", cmd: "npm", args: ["run", "-s", "lint"] },
  { name: "Unit tests", cmd: "npm", args: ["test", "-s"] },
  { name: "Database security suite", cmd: "npm", args: ["run", "-s", "test:db"], needs: ["PGHOST"] },
  { name: "API gate (staging)", cmd: "node", args: ["tests/release-gate/api-gate.mjs"], needs: ["GATE_PASSWORD", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] },
  { name: "Application gate (staging)", cmd: "node", args: ["tests/release-gate/app-gate.mjs"], needs: ["GATE_PASSWORD", "GATE_BASE_URL", "NEXT_PUBLIC_SUPABASE_URL"] },
];

const summary = [];
let failed = false;
for (const s of stages) {
  const missing = (s.needs ?? []).filter((k) => !env[k]);
  if (missing.length) {
    summary.push(`SKIPPED  ${s.name} (set ${missing.join(", ")})`);
    continue;
  }
  console.log(`\n=== ${s.name} ===`);
  const r = spawnSync(s.cmd, s.args, { stdio: "inherit", env });
  if (r.status !== 0) {
    summary.push(`FAILED   ${s.name}`);
    failed = true;
    break;
  }
  summary.push(`PASSED   ${s.name}`);
}

console.log("\nRelease gate summary\n" + summary.map((l) => `  ${l}`).join("\n"));
const skipped = summary.some((l) => l.startsWith("SKIPPED"));
if (failed) console.log("\nNOT READY: a release-gate stage failed.");
else if (skipped) console.log("\nINCOMPLETE: some stages were skipped, so this run can't approve a release.");
else console.log("\nALL RELEASE-GATE STAGES PASSED.");
process.exit(failed ? 1 : skipped ? 3 : 0);
