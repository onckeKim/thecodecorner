# Phase 12 prerequisites

Everything below must exist or be decided before (or during) production deployment. Items
marked **⟨decision⟩** or **⟨value⟩** need the business owner; nothing here has been invented.

## Decisions and inputs from the business
1. Production domain: **⟨value⟩**.
2. Hosting platform: **⟨decision⟩** Netlify (configured today, `netlify.toml`) or Vercel (works without changes; set the same environment variables).
3. Supabase plan (paid, with backups; PITR optional) and region: **⟨decision⟩** (latency for South African learners vs POPIA cross-border considerations).
4. Transactional email provider and sender address on the domain: **⟨value⟩** (the built-in sender limited registration to a few emails per hour during testing).
5. Support email address (a monitored mailbox): **⟨value⟩**.
6. Privacy Policy and Terms of Use, reviewed by a legal adviser (POPIA): **⟨documents and URLs⟩**.
7. Retention periods, certificate handling after account deletion, audit-log retention: **⟨decisions⟩** (see `privacy-and-data.md`).
8. Malware scanning for uploads (service, or documented acceptance of the residual risk): **⟨decision⟩**.
9. Launch curriculum written and reviewed (see `curriculum-launch-matrix.md`): **⟨content⟩**.
10. Named reviewers and an internal review-turnaround target: **⟨people, target⟩**.

## Supabase production
11. Create the project with the chosen plan and region; enable backups/PITR.
12. Apply all migrations (`supabase db push`); run `npm run test:db` locally on the same commit first.
13. Load the configuration seed with the launch curriculum; upload resource files.
14. Set `private.server_secrets.sql_grader` to a new production secret.
15. Auth: Site URL `https://⟨domain⟩`, redirect URL `https://⟨domain⟩/auth/confirm`, confirmations ON, leaked-password protection ON, custom SMTP with SPF/DKIM/DMARC on the domain, sign-in rate limit raised (server-side sign-ins share one IP).
16. Storage: buckets exist from the migrations; confirm the per-file limit matches the plan (PBIX may need more than 50 MB).
17. Admin → Settings: environment = Production, support email, certificate issuer name, Privacy Policy and Terms URLs.
18. First admin via the documented one-time SQL (operations runbook); reviewers via the admin UI.
19. Run the Supabase security and performance advisors; expected findings are listed in the handover.

## Hosting production
20. Project connected to the repository's release branch; Node 22; build `npm run build`.
21. Environment variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL=https://⟨domain⟩`, `SQL_GRADER_SECRET`, `DEPLOYMENT_ENVIRONMENT=production`, optional `ALERT_WEBHOOK_URL`.
22. Domain, DNS and HTTPS; decide on HSTS `preload`.
23. Uptime monitor on `https://⟨domain⟩/api/health`; alert channel for `ALERT_WEBHOOK_URL`.
24. Verify on the deployed runtime: the SQL grading worker starts (`sql.sandbox_unavailable` must not appear), the CSP allows the SQL engine and uploads, and certificate PDFs download.

## Staging (before go-live)
25. Staging = the current Supabase project (`deployment_environment = staging`) plus a staging deploy of the same build.
26. Load `tests/release-gate/fixtures.sql` with a fresh password, run `npm run test:release` with all six stages, then run `tests/release-gate/cleanup.sql`.
27. Restore drill: restore a backup into a non-production project and verify (backup-and-recovery doc).
28. Cross-browser smoke test on real Edge, Firefox and Safari (iOS): sign-in, quiz, SQL playground, PBIX upload, certificate PDF.

## Go-live and rollback
29. Production smoke test with one internal account (register → confirm email → onboarding → lesson → quiz → SQL challenge → project upload), then remove or keep it as staff.
30. Rollback: previous deployment on the host; database backups taken before every migration.
31. Public SEO for public pages only: `robots.txt`, sitemap, Open Graph. Learner and admin areas stay non-indexed.
