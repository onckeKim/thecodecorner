# Security controls (state at the end of Phase 11)

Each control is covered by an automated test in the release gate (`docs/production/release-gate.md`).

## Authentication and sessions
- Supabase Auth owns passwords. The app never logs or stores them. Email confirmation is required.
- **Session check on every request:** the request proxy validates the session with Supabase Auth (`getUser`, so revoked sessions are rejected), refreshes cookies, and forwards the validated user ID to server rendering in an internal header. Any client-sent copy of that header is stripped first.
- **Database authority:** RLS still authorises every query from the session token itself.
- **Neutral responses:** sign-in errors ("Incorrect email or password."), password reset ("If an account exists…"), confirmation resend and registration (identical message whether or not the address is registered).
- **Safe redirects:** `?next=` accepts same-site paths only (open redirects are blocked).
- **Password change:** a password reset signs out every session.

## Abuse protection (rate limits)

| Action | Limit (shared across server instances) | Provided by |
|---|---|---|
| Sign-in | 100 per IP / 10 min; **10 failed** attempts per account / 15 min (successful sign-ins never count) | The Code Corner |
| Registration | 30 per IP / hour | The Code Corner |
| Confirmation resend | 30 per IP / hour + 3 per address / hour | The Code Corner |
| Password reset request | 10 per IP / hour + 3 per address / hour | The Code Corner |
| Password change | 10 per account / hour | The Code Corner |
| SQL challenge grading | 20 per learner / minute (before any sandbox work) + the database's own per-minute submission limit | The Code Corner + database |
| Upload requests | 40 per learner / 10 min | The Code Corner |
| Quiz starts | 20 per learner / 10 min | The Code Corner |
| Project submission | 10 per learner / 10 min (the database also allows only one draft and one active submission) | The Code Corner + database |
| Certificate verification | 60 per IP / minute | The Code Corner |
| Auth endpoints, email sending | Supabase Auth limits (sign-in/sign-up per IP; emails per hour, very low on the built-in sender) | Supabase |

Counters live in `private.rate_limits`, keyed by one-way hashes (no emails or IPs stored).
Browsers can't drive them: every call carries an HMAC made with the server-only secret.

Note: Supabase sees sign-ins as coming from the **app server's** IP, so its per-IP auth limit
is shared by all learners. Raise it for production (Phase 12); IP forwarding would require a
Supabase secret key, which this app deliberately doesn't hold.

## Authorisation
- RLS on all 54 tables; 142 policies.
- **Admin-only work** runs through SECURITY DEFINER functions that check `is_admin()` / `can_review_projects()` and write the audit log.
- **Admin area:**
  - learners get **404** on every `/admin` route (decided in the proxy before rendering);
  - reviewers are redirected to the review queue;
  - layouts and every server action check again.
- **Reviewers:** review queue and workspace only; can't review their own submission.
- **Validation helpers** (`assessment_problems`, `exercise_problems`) and the publish-check trigger functions aren't callable through the API.

## Protected data
- Answer keys, SQL model answers and expected results, and reviewer guides live in tables learners can't read. The quiz page payload carries no answers (tested).
- Scores, passes, XP, achievements, streaks and certificates are written only by trusted database functions. Direct inserts and updates are refused (tested).
- **Admin XP adjustments are idempotent:** a request ID is issued with the form.

## SQL sandbox (layered)
1. **Statement policy:** one read-only statement. Writes, DDL, ATTACH/DETACH, PRAGMA, transactions, extensions and file functions are refused, whatever the comments, case or separators.
2. **Engine:** SQLite compiled to WebAssembly, holding only the synthetic training dataset in memory, a fresh database per query.
   - `query_only` (writes fail);
   - `trusted_schema=OFF`;
   - 64 MB heap cap;
   - only the first statement is ever executed;
   - no extension loading or host file access.
3. **Isolation:** a separate worker thread, terminated on timeout (about 4 s); results capped at 5,000 rows.
4. **Grading results** are HMAC-signed by the server, so a forged pass is refused by the database.

There is no network, application database, environment or credentials inside the sandbox.

## Files
- **Private buckets** (50 MB per file on the current plan; MIME allow-lists).
- **Uploads:** the server generates the path; a learner can only upload to a registered pending path on their own draft. File signatures are checked before an upload is confirmed.
- **Downloads:** short-lived signed URLs, issued only after the server resolves the file from trusted records; always served as attachments.
- **Not malware-scanned:** reviewers are told so on the review page; see the operations runbook. Residual risk: Medium. A scanning service is a Phase 12 decision.
- **Interrupted uploads** retry automatically.

## Browser security headers (all HTML responses)
- `Content-Security-Policy`:
  - per-request nonce, with `strict-dynamic`;
  - `'wasm-unsafe-eval'` (for the SQL engine only);
  - no `'unsafe-eval'` and no inline scripts in production;
  - `connect-src` limited to this site and the Supabase project;
  - `frame-src` limited to youtube-nocookie and Vimeo;
  - `frame-ancestors 'none'`, `object-src 'none'`, `upgrade-insecure-requests` on HTTPS.
- `Strict-Transport-Security: max-age=31536000; includeSubDomains`. Decide on `preload` for the production domain.
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera, microphone, geolocation, payment, usb off), `Cross-Origin-Opener-Policy: same-origin`, no `X-Powered-By`.
- Private pages: `Cache-Control: private, no-cache, no-store`.

## Secrets
- The **only** application secret is `SQL_GRADER_SECRET`: server-only, ≥ 32 characters, different per environment, and never in the client bundle (verified in the build output).
- **No service-role key** anywhere: not in the code, config or git history.
- The demo-learner password that used to be in `supabase/dev/demo_learners.sql` was removed; the demo accounts were deleted from staging. That password was never valid on any other account.
- `ALERT_WEBHOOK_URL`, if set, is also server-only.
