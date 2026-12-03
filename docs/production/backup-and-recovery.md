# Backup and recovery

**Status at the end of Phase 11:** the procedures and tooling exist and were tested on
non-production data. **No production backup is configured yet**, because the production project
doesn't exist yet (Phase 12). The current (staging) project is on the Supabase Free plan, which
has no managed backups.

## What must be protected

| Data | Lives in | Covered by |
|---|---|---|
| Accounts (auth) | Supabase Auth (`auth.users`) | Database backup |
| Profiles, preferences, enrolments, progress, quiz and SQL attempts, submissions metadata, review scores and feedback, XP ledger, achievements, streak days, **certificate records**, audit log, curriculum, settings | PostgreSQL | Database backup |
| Certificate PDFs | Not stored: regenerated on demand from the certificate record (byte-identical) | Database backup (the record is enough) |
| Learner project files (xlsx, pbix, sql, pdf, images) | Storage bucket `project-submissions` (private) | **Storage backup** (not included in database backups) |
| Curriculum resources and project/capstone datasets | Storage bucket `learning-resources` (private) | Storage backup; the originals are also in the repository (`supabase/dev/resources/`, regenerable with `npm run content:projects`) |
| Grader secret | `private.server_secrets` + host env var | Database backup + the host's settings; keep a copy in the team password manager |

## Backup approach (production)

1. **Database: Supabase managed backups.** On a paid plan, daily backups are automatic. Enable
   **Point-in-Time Recovery** if the budget allows (restores to any second within the retention
   window). Responsibility: owner (plan and settings), verified monthly.
2. **Storage: `scripts/backup-storage.mjs`**, run by an administrator on a schedule (weekly to
   start, daily once real submissions arrive):
   `BACKUP_ADMIN_EMAIL=… BACKUP_ADMIN_PASSWORD=… node --env-file=.env.production scripts/backup-storage.mjs <encrypted backup folder>`
   It downloads both private buckets through the normal access rules (no service-role key) and
   writes `manifest.json` with each file's size and SHA-256. Keep the output encrypted, access-
   controlled and within the agreed project-file retention period.
3. **Independent logical dump** (optional, before risky releases): `pg_dump -Fc` with the
   production connection string (Supabase → Settings → Database). Store like the storage backup.
4. **Before every migration on production:** confirm the latest daily backup exists (or take a
   `pg_dump`), because migrations are forward-only.

## Recovery procedures

- **Accidental change to a few records:** prefer an audited correction through the admin tools
  (Learners → record → corrections). Every admin change is in the audit log with old and new values.
- **Database loss or corruption:** Supabase dashboard → Database → Backups → restore (or PITR to
  a time before the incident). Restores replace the whole database. Then run the post-restore checks below.
- **Storage loss:** re-upload from the latest storage backup (`supabase storage cp` or the
  dashboard), check against `manifest.json` hashes. Curriculum resources can also be re-uploaded
  from the repository.
- **Post-restore checks:** `select count(*) from public.admin_audit_log` (rises monotonically),
  integrity queries from the launch-readiness assessment (duplicates, progress ranges, orphan
  submissions), XP ledger = displayed totals, then the release-gate API suite against the restored
  environment if it is non-production.

## Tests performed (Phase 11)

| Test | Environment | Result |
|---|---|---|
| `pg_dump -Fc` of a fully exercised test database (learner progress, submissions, review scores, certificates, XP ledger, audit log), restore into an empty database | Local PostgreSQL 16 (non-production) | **Identical:** row counts, XP sum, certificate fingerprint, 142 policies, RLS on every table, audit triggers; audit records still refuse edits after restore. Dump 680 KB, restore ≈ 1 s |
| `scripts/backup-storage.mjs` against staging | Staging (admin fixture account) | 12/12 resource files downloaded; all SHA-256 hashes verified |
| Supabase managed backup restore | N/A | **Not possible on the Free plan. Phase 12:** perform one restore drill on the production project before launch (or on a paid staging project) |
| Storage restore from backup into a project | N/A | **Phase 12:** restore one file set into staging and verify hashes |

## Responsibilities

| Task | Owner | Frequency |
|---|---|---|
| Paid plan, backups/PITR enabled | Business owner | Once (Phase 12), review yearly |
| Confirm the latest database backup exists | Operator on duty | Weekly + before each migration |
| Run storage backup | Operator / admin | Weekly → daily once learners submit |
| Restore drill | Technical lead | Before launch, then quarterly |
