# Environments and configuration

The Code Corner runs in three separated environments. Each has its **own Supabase project**,
its **own Storage**, its **own users** and its **own `SQL_GRADER_SECRET`**. Data never moves
from production to the others.

| | Development | Staging (preview) | Production |
|---|---|---|---|
| Purpose | Local work and automated tests | Production-like acceptance testing, release gate | Real learners |
| Supabase project | Local PostgreSQL for `npm run test:db`; may share the staging project for UI work | The existing `thecodecorner` project (us-east-2, Free plan): **reclassified as staging in Phase 11** | **New project, created in Phase 12** (paid plan, region to be decided) |
| App host | `npm run dev` / `npm start` on a laptop | Deploy previews or a staging site on the chosen host | Production site on the chosen host |
| `deployment_environment` setting | `development` | `staging` | `production` |
| Test accounts | Any | Release-gate fixtures (`gate-*@thecodecorner.test`), optional demo learners | **None**. Fixture and demo scripts refuse to run |
| Learner data | Synthetic only | Synthetic only | Real; never copied to other environments |

Set `deployment_environment` in **Admin → Settings → Environment** (stored in `platform_settings`).
On production it blocks `supabase/dev/demo_learners.sql` and `tests/release-gate/fixtures.sql`.

## Environment variables

Names only; values live in the host's environment settings and in `.env.local`, which is never
committed. See `.env.example`.

| Variable | Exposure | Development | Staging | Production | Notes |
|---|---|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Browser-safe (public) | Required | Required | Required | Project URL of *that* environment |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser-safe (public) | Required | Required | Required | Publishable/anon key; every table is protected by RLS |
| `NEXT_PUBLIC_SITE_URL` | Browser-safe (public) | `http://localhost:3000` | Staging URL | `https://<production domain>` | Auth email links and certificate verification URLs; set **before** the first certificate |
| `SQL_GRADER_SECRET` | **Server secret** | Required for SQL grading, uploads, rate limits | Required | Required | ≥ 32 random characters, different per environment; the same value is stored in the database (`private.server_secrets`, name `sql_grader`) |
| `DEPLOYMENT_ENVIRONMENT` | Server | optional | `staging` | `production` | Label on every log line |
| `ALERT_WEBHOOK_URL` | **Server secret** | – | optional | Recommended | https incoming-webhook for error alerts |
| `GATE_PASSWORD`, `GATE_BASE_URL` | Tooling only | – | For the release gate | **Never** | Not set on the host |
| `BACKUP_ADMIN_EMAIL`, `BACKUP_ADMIN_PASSWORD` | Tooling only | – | optional | On the operator's machine only | Storage backup script |

**Not used:** the Supabase service-role / secret key. Nothing in the application needs it;
privileged operations are database functions that check the caller's role. Don't add it to the host.

`NEXT_PUBLIC_*` values are inlined at build time, so **redeploy after changing them**.

## Supabase configuration per environment (dashboard)

- **Authentication → URL configuration:** Site URL = that environment's `NEXT_PUBLIC_SITE_URL`;
  redirect URLs include `<site>/auth/confirm` (plus preview domains for staging only).
- **Authentication → Providers → Email:** confirm email ON; minimum password length 8 (matches the app's rules).
- **Authentication → Attack protection:** leaked-password protection ON (production at least).
- **Authentication → SMTP:** custom SMTP on the production sender domain (see `phase-12-prerequisites.md`).
- **Authentication → Rate limits:** the app's own limits sit in front of Supabase's. Sign-ins
  reach Supabase from the app server, so Supabase's per-IP limit applies to the *server's*
  address; raise "sign-ins/sign-ups" for production or enable IP forwarding. Forwarding requires a
  Supabase secret API key, which this app deliberately doesn't hold, so raising the limit is the
  recommended route.
- **Storage:** buckets are created by the migrations (both private). Check the per-file limit
  matches the plan (Free plan: 50 MB).

## Building a fresh database from migrations

Verified in Phase 11: `scripts/test-db.sh` builds an empty PostgreSQL database from all 19
migrations, loads the seeds and runs 570 checks; CI runs the same on every push.

Production (Phase 12):

1. Create the project (paid plan, chosen region), enable backups/PITR.
2. `npx supabase link --project-ref <ref>` then `npx supabase db push` (applies `supabase/migrations/` in order).
3. Load **configuration seed** (launch content, not development data):
   `supabase/seed.sql` (path, courses, lessons, settings, XP rules, levels, achievements),
   `supabase/seed_sql.sql` (SQL datasets and challenges), `supabase/seed_projects.sql` +
   `supabase/seed_project_data.sql` (projects, rubrics, reviewer guides). Replace demo lesson text
   with the launch curriculum first (see `curriculum-launch-matrix.md`).
4. Upload resource files (`scripts/upload-dev-resources.mjs`, signed in as an admin).
5. Store the grader secret: `insert into private.server_secrets (name, value) values ('sql_grader', '<secret>') on conflict (name) do update set value = excluded.value;`
6. Admin → Settings: environment = Production, support email, issuer name, Privacy/Terms URLs.
7. First admin (see `operations-runbook.md` → *Production admin*).

**Never run** on production: `supabase/dev/demo_learners.sql`, `tests/release-gate/fixtures.sql`,
`supabase/tests/*` (the stubs would damage a real Supabase project).

## Seed data classification

| Data | Where | Production? |
|---|---|---|
| Data Analyst path, courses, modules, lessons, quizzes, SQL datasets and challenges, projects, rubrics, reviewer guides | `supabase/seed*.sql` | Yes: **configuration seed** (lesson text to be replaced by launch curriculum) |
| XP rules, level thresholds, achievement definitions, platform settings, onboarding options | `supabase/seed.sql`, migrations | Yes |
| Demo draft lesson "Grouping and Aggregation" | `supabase/tests/fixtures.sql` (moved out of the seed in Phase 11) | No (tests only) |
| Demo learners | `supabase/dev/demo_learners.sql` | No (development/staging only; password chosen at run time) |
| Release-gate accounts | `tests/release-gate/fixtures.sql` | No (staging only) |
