# Operations runbook (MVP)

Short, proportionate procedures for the first months of operation. "Operator" means whoever is
on duty (initially the owner). Every admin change is recorded in **Admin → Audit log**.

## Roles

| Role | Can | Granted by |
|---|---|---|
| Learner | Learn, submit projects, see own records | Registration |
| Reviewer | Review queue and review workspace only (submissions, files, scores, feedback) | Admin → Learners → *Make reviewer* (reason required, audited) |
| Administrator | Everything: curriculum, learners, XP, certificates, roles, settings, audit, exports | Admin → Learners → *Make admin*; the **first** admin by SQL (below) |

### Production admin (first account only)
1. The owner registers on the live site with their own email and confirms it.
2. In the Supabase SQL editor (project owner only):
   `insert into public.user_roles (user_id, role_id) select id, 'admin' from auth.users where email = '<owner email>';`
3. Sign out and back in; open `/admin`. All later role changes go through the admin UI.
No default passwords, no shared admin accounts, no credentials in code or seed files.

## Project review workflow

Human review is required for the **Excel project** (Mzansi Retail), the **Power BI project**
(Ubuntu Logistics) and the **Data Analyst Capstone**.

1. **Find work:** Admin → Reviews (reviewers land here). Filter *Waiting*. The list is ordered
   oldest-first; the dashboard shows the oldest wait.
2. **Order:** oldest submission first. Capstones before projects when a learner is otherwise finished.
3. **Start review:** *Start review* marks it *Under review* (prevents two reviewers working on it).
4. **Open files** with care: they are learner uploads and **not malware-scanned**. Open them on a
   patched machine, in Excel Protected View / Power BI Desktop with macros disabled, never on a
   machine holding production credentials in an unlocked session.
5. **Score** every rubric criterion, tick each **critical requirement** that is met (capstone), and write
   feedback, strengths, improvements and next steps. The reviewer guide on the page lists what to check
   and the dataset's deliberate quality issues.
6. **Decide:**
   - **Passed:** pass mark reached *and* every critical requirement met. Completes the lesson, awards XP;
     the capstone pass completes the path and issues the certificate automatically.
   - **Changes requested:** list each required change. The learner resubmits a new version; history is kept.
   - **Not passed:** use rarely (e.g. plagiarism); explain why.
7. **Unresolved / stuck:** a submission *Under review* for more than 5 working days, or one the reviewer
   can't decide, goes to an administrator. Admins can also handle a learner's dispute by reviewing the
   history (every version, score and decision is kept).
8. **Turnaround:** no guaranteed turnaround is promised to learners until the business sets one.
   Monitor the oldest wait daily during beta.

Capacity guide: each learner who completes the path generates at least 3 reviews (about 6 with
one resubmission each).

## Learner support workflow

Contact route: the **Help & support** page (`/support`, linked in the footer) shows the support
email configured in **Admin → Settings** and the information to include. Self-service fixes cover
most account problems.

| Issue | Steps |
|---|---|
| Can't sign in | Ask them to use *Forgot password*. If "Too many attempts": wait 15 minutes (per-account limit). Check Supabase → Authentication → Users that the account exists and is confirmed (don't reveal this to an unverified requester) |
| Confirmation / reset email missing | Check spam; resend from `/register?resend=`. Check Supabase Auth logs for send errors and the SMTP provider's dashboard. If the hourly email limit is hit, wait and confirm SMTP is configured |
| Reset link "expired" | Links are single-use and short-lived; request a new one |
| Wrong progress | Admin → Learners → record. Use *Correct progress* (complete a manual lesson or reset a lesson) with the reason; check the impact shown. Quiz/SQL/project passes can't be forced; they come from real attempts and reviews |
| Wrong XP | Admin → Learners → *Adjust XP* with reason (reversible, audited) |
| Wrong name on certificate | Ask the learner to fix their profile name, then Admin → Certificates → *Reissue* with the corrected name; the old certificate shows as superseded on verification |
| Privacy request (access, correction, deletion) | See `privacy-and-data.md` → *Handling privacy requests* |

Verify identity before acting: reply only to the account's registered email address.

## Incident procedures

### Failed upload
1. Ask for file type, size and the message shown. Limits: deliverable's types/size, bucket max 50 MB (Free plan).
2. Uploads retry automatically up to 3 times on connection drops. Repeated failure on a large PBIX on mobile data → advise stable Wi-Fi.
3. Logs: `upload.*` events. "Too many uploads": the per-learner limit (40 per 10 minutes), wait.
4. Abandoned uploads are cleaned up when the learner removes the file or submits.

### Password reset problem
See the support table; check SMTP. Never set passwords for learners.

### Project review backlog
If the oldest wait passes the internal target: add a reviewer (Admin → Learners → *Make reviewer*), pause new beta invitations, tell waiting learners.

### Certificate problem
- Verification says "not found": check the code in the link; the learner's certificate list shows the exact link.
- Issued in error: Admin → Certificates → *Revoke* (reason required, kept private). Verification then shows it as not valid.
- Not issued after a capstone pass: Admin → Learners → record; check the path shows complete. Certificates issue only when every required course is complete. `rewards.*` errors in logs → Admin dashboard *failed reward events*.

### Curriculum publishing error
Publishing is blocked when content is incomplete; the message lists the problems (e.g. quiz without active questions, challenge without a tested model answer). Fix them in the editor and publish again. **Admin → Health** lists every curriculum problem. Use *Preview* before publishing; to withdraw, set the item back to draft or archive it. Published items with learner history can't be deleted.

### SQL engine failure
- Playground (in the browser): check the browser console for blocked `/sql/sql-worker.js` or `.wasm`; CSP must allow `'wasm-unsafe-eval'` and `worker-src 'self'`.
- Grading (on the server): `sql.sandbox_unavailable` = the server couldn't start the WebAssembly engine (deployment missing `sql.js` files, see `outputFileTracingIncludes` in `next.config.ts`); `sql.sql_grader_secret_missing` = env var not set; `sql.dataset_version_mismatch` = re-run *Test and save validation* for that challenge.
- Learners see "isn't available right now" and their query stays in the editor; no attempt is lost.

### Suspected security issue
1. Don't discuss details publicly. Record time, what was seen, who reported it.
2. Contain: remove a compromised admin/reviewer role (Admin → Learners), or in Supabase revoke the user's sessions; rotate `SQL_GRADER_SECRET` (host env + `private.server_secrets`) if server signing may be exposed.
3. Investigate with Admin → Audit log (who changed what) and Supabase logs.
4. If learner personal data may have been accessed: POPIA requires notifying the Information Regulator and affected learners as soon as reasonably possible. Involve the business owner and legal adviser.
5. Fix, add a release-gate test that reproduces it, redeploy.

### Production outage
1. Confirm: `/api/health` (503 = database), host status page, Supabase status page.
2. App down, database fine → host: redeploy the last good deployment (instant rollback).
3. Database down → Supabase support/status; Free/Pro projects may be paused or over quota: check the dashboard.
4. Communicate a short status on the support channel.

### Rollback and escalation
- **App:** roll back to the previous deployment in the host's dashboard (Netlify *Deploys → Publish deploy*; Vercel *Promote*). Safe because each release's migrations are backwards-compatible with the previous app version, or are released separately.
- **Database:** migrations are forward-only. Take/confirm a backup before migrating; to undo, write a new corrective migration, or restore the backup as a last resort (loses later data).
- **Escalation:** operator → technical lead → business owner (for anything involving learner data, money or public communication).

## Curriculum publication procedure
1. Author in **draft** (Admin → Paths/Courses/Modules/Lessons; blocks editor).
2. Attach quizzes, SQL challenges (*Test and save validation*), resources.
3. **Preview** as a learner; check on a phone width.
4. Check **Admin → Health** shows no problems for it.
5. Publish child items first, then the parent. Publishing runs the database validation.
6. Spot-check as a learner account on staging before publishing the same change on production.
7. Record significant curriculum releases (what changed) in the team's change log.
