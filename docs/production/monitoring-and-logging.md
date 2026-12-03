# Monitoring and logging

## What exists (Phase 11)

**Structured logs.** Every operational event is one JSON line on stdout/stderr
(`src/server/observability/log.ts`), collected by the host's function logs (Netlify: *Logs →
Functions*; Vercel: *Logs*).

```json
{"ts":"2026-12-02T13:26:10.811Z","level":"warn","event":"rate_limit.exceeded","env":"production","rule":"loginEmail"}
```

- **Redaction, before anything is written:** values whose field name looks like a secret or personal data become
  `[redacted]` (password, token, secret, key, authorization, cookie, email, signature, sql, query,
  answer, content, file/user names); objects are dropped; long strings are cut to 160 characters.
  Learner SQL, answers, file contents, emails and passwords never reach the logs. Unit-tested.
- **Unhandled server errors:** `src/instrumentation.ts` (`onRequestError`) logs every unhandled
  error in pages, route handlers and server actions as `server.unhandled_error`, with the
  route pattern, method, error type and digest. Users only ever see the generic error page; the
  digest links what they see to the log line.
- **Alerts (optional):** set `ALERT_WEBHOOK_URL` (https incoming webhook of the team's chat or incident
  tool) and every error-level event is also POSTed as `{ text, event, … }`, at most once per event
  type every 5 minutes per server instance.
- **Health check:** `GET /api/health` returns `200 {"status":"ok","database":"ok",…}` or `503` when
  the database can't be reached. No configuration, schema or error text is returned. Point an
  uptime monitor at it (1–5 minute interval).

## Events to watch

| Area | Event(s) | Meaning / action |
|---|---|---|
| Any | `server.unhandled_error` | A page or action crashed. Find the route and digest; reproduce on staging |
| Availability | `health.check_failed`, uptime monitor | Database unreachable or app down → *Outage* runbook |
| Auth | `auth.sign_up_failed`, `auth.reset_request_failed`, `auth.password_update_failed` | Usually SMTP / email limits → check Supabase Auth logs and SMTP provider |
| Abuse | `rate_limit.exceeded` (rule) | Occasional is normal; sustained on one rule = attack or a limit set too low |
| Abuse controls | `rate_limit.store_failed`, `rate_limit.not_configured` | Shared limiter unavailable: falling back to per-instance limits. Check `SQL_GRADER_SECRET` and the database |
| SQL | `sql.sandbox_unavailable`, `sql.grading_failed`, `sql.key_request_failed`, `sql.dataset_version_mismatch`, `sql.sql_grader_secret_missing` | SQL grading broken → *SQL engine failure* runbook |
| Uploads | `upload.signed_url_failed`, `upload.signing_not_configured`, `upload.storage_cleanup_failed`, `upload.discard_cleanup_failed` | Upload start or cleanup failed → *Failed upload* runbook |
| Downloads | `downloads.*` | Resource or submission file couldn't be signed |
| Rewards | `rewards.sync_failed`, `rewards.retry_failed`, `dashboard.rewards_unavailable` | Reward processing problem; learning progress is unaffected |
| Admin | `admin.action_failed` | An admin action hit an unexpected error |

Database-side signals (Supabase dashboard): **Reports** (API/DB load), **Logs → Postgres / Auth /
Storage**, **Advisors** (security & performance; run after every migration).
Business signals in the app: **Admin dashboard** (oldest waiting submission, failed reward events,
curriculum problems) and **Admin → Health**.

## Configure in Phase 12

1. Host log retention: check the plan's retention, and add a log drain if longer retention is needed.
2. `ALERT_WEBHOOK_URL` set on production (and staging if useful).
3. External uptime monitor on `https://<domain>/api/health`, alerting the same channel.
4. Supabase: enable email alerts for the project (usage, downtime) for the owner.
5. Optional: a dedicated error-tracking service (e.g. Sentry). Not added in Phase 11 to avoid a new
   processor of learner data before the privacy review; `onRequestError` is the integration point.

## What is deliberately not logged

Passwords, tokens, cookies, email addresses, learner names, SQL text, quiz answers, file names
and contents, request bodies, query strings and IP addresses (rate-limit keys are one-way hashes).
