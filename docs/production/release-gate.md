# Release gate

One command runs every launch-critical check in order and stops at the first failure:

```bash
npm run test:release
```

| # | Stage | What it proves | Needs |
|---|---|---|---|
| 1 | TypeScript | The code type-checks | – |
| 2 | Lint | Project lint rules (0 errors, 0 warnings at Phase 11) | – |
| 3 | Unit tests (`tests/unit`) | Scoring and pass marks, progress logic, SQL policy and sandbox (writes, chained statements, ATTACH/PRAGMA, file functions, runaway and huge queries, valid queries), CSP, log redaction, project file rules, rewards, admin helpers | – |
| 4 | Database security suite (`supabase/tests`) | Builds a clean database from **all migrations**, then 570 checks: RLS ownership for every learner table, admin/reviewer separation, answer-key and model-answer protection, progress, quiz, SQL, project and capstone integrity, XP idempotency, certificate eligibility/uniqueness/revocation, audit immutability, rate limiter, data export | `PGHOST`, `PGPORT`, `PGUSER` of a throwaway PostgreSQL ≥ 15 |
| 5 | API gate (`tests/release-gate/api-gate.mjs`) | 90 attacks through the real Supabase API with the public key: cross-learner reads/writes (18 tables + object ids), private storage (download, sign, list, delete, public URL), forged progress/passes/XP/achievements/certificates, protected curriculum data, learner and reviewer refused admin functions, reviewer/admin positive paths, idempotent XP, audited export | Staging Supabase env + `GATE_PASSWORD`, fixtures loaded |
| 6 | Application gate (`tests/release-gate/app-gate.mjs`) | 46 checks against the running app: security headers and CSP, visitor redirects, learner 404s on every admin route, cross-learner file download, forged internal header, quiz page carries no answers, open redirect, reviewer limited to reviews, admin access, private exports, health and support pages | Running build + `GATE_BASE_URL` |

A run is only an approval when **all six stages ran and passed** (`exit 0`). Skipped stages are
reported and return exit code 3.

## Setting up staging for stages 5–6

1. **Only on a staging project** (the scripts refuse a project whose `deployment_environment` is `production`).
2. Edit the password in the first line of `tests/release-gate/fixtures.sql` (≥ 12 characters; don't commit it) and run the file in the Supabase SQL editor.
3. Export `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (staging), `GATE_PASSWORD`, and `GATE_BASE_URL` (a running staging build).
4. `npm run test:release`
5. Clean up when no longer needed: `tests/release-gate/cleanup.sql`.

## CI

`.github/workflows/ci.yml` runs stages 1–4 plus a production build on every push and pull request
(PostgreSQL service container for stage 4). Stages 5–6 run from **Actions → CI → Run workflow →
"Also run the API and application gates against staging"** once these repository secrets exist:
`STAGING_SUPABASE_URL`, `STAGING_SUPABASE_ANON_KEY`, `STAGING_GATE_PASSWORD`, `STAGING_BASE_URL`.

## Automatic NOT READY conditions

Any failure in the following blocks Phase 12 / a release, however unlikely it seems:
cross-user private-data access, learner admin access, service-role exposure, assessment answer
leakage, client-forged pass, SQL sandbox reaching application data, public submission files,
self-passed project or capstone, self-awarded rewards, fraudulent certificate, broken core auth,
failing production build, migrations that can't build a clean database.
