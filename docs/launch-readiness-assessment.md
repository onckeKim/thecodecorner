# The Code Corner — MVP Hardening & Launch Readiness Assessment

Assessment date: 2 December 2026 · Code assessed: commit `4c16c96` (branch `onckekim/bold-turing-xn6ylv`) · Hosted
Supabase project `thecodecorner` (Free plan, region us-east-2).

**How this was assessed.** Everything below comes from inspecting the code and the live database, and from
tests run during this assessment. Assumptions are marked as such. The tests were:

- a clean database built from migrations;
- a production build;
- type-checking, lint, the unit tests and the database suite;
- live attack scripts against the hosted project, using two temporary learners;
- the production server driven by a Chromium browser, measuring timings, axe accessibility, keyboard focus and five screen widths;
- a direct SQL sandbox attack;
- 45 MB and 55 MB signed uploads;
- data-integrity SQL against the hosted data.

All temporary accounts, files and records created for testing were removed afterwards, and the totals were checked
(0 temporary users, 0 submission files, 0 certificates). **No findings were fixed during this assessment.**

---

## Executive Summary

**The platform's core works and is well protected. The product is not ready to launch.**

All ten phases' workflows exist and function:

- authentication and onboarding;
- the dashboard and roadmap;
- lessons, quizzes and the SQL sandbox;
- projects and the capstone with human review;
- XP, achievements and certificates;
- the admin CMS.

Security testing found **no learner-to-learner data exposure, no privilege escalation, no answer-key leakage, no path
from learner SQL to application data and no public access to private files**:

- 76 of 78 direct-API cross-user and privilege checks passed. Both misses were investigated: one was a test artefact
  and the other is a low-severity metadata disclosure.
- 23 of 25 app-route checks passed. The two flagged pages were confirmed not to leak data.
- 26 of 26 sandbox checks passed.
- 540 of 540 database checks passed.

What stands between the product and real learners is mostly **not code**:

- the **curriculum is seed/demo depth** (28 lessons, 450–2,100 characters each);
- the hosted project is on the **Supabase Free plan with no backups**;
- there are **no monitoring, legal/privacy pages, support channel, custom email sender or separate production environment**;
- the shared hosted project still holds **demo accounts whose password is in the repository**.

**Recommendation: READY FOR PHASE 11 HARDENING.**

---

## MVP Feature Matrix

Status: **COMPLETE** works end to end as tested · **PARTIAL** works with gaps · **MISSING** · **BROKEN** · **BLOCKED** ·
**N/A**. The severity column is the severity of the gap; "—" means no gap.

| Area | Capability | Status | Gap severity | Evidence / gap |
|---|---|---|---|---|
| Auth | Registration | COMPLETE | — | Phase 2 E2E; neutral email-confirmation flow |
| Auth | Login / logout | COMPLETE | — | Used throughout this audit |
| Auth | Email verification | PARTIAL | Launch Blocker | Flow works; sender is not configured for production (see Infrastructure) |
| Auth | Password reset | PARTIAL | Launch Blocker | Flow works, with neutral responses and expired/invalid link messages; depends on the same email sender |
| Auth | Session persistence/refresh | COMPLETE | — | The proxy refreshes the cookie; server actions report an expired session instead of redirecting |
| Auth | Protected routes | COMPLETE | — | A visitor gets a 307 to `/login?next=…` on every private route tested |
| Auth | Role protection | COMPLETE | — | Learner and reviewer were refused on every admin page and function (live) |
| Onboarding | Profile, goal, level, tools, weekly target | COMPLETE | — | Phase 2 E2E; DB tests |
| Onboarding | Data Analyst enrolment | COMPLETE | — | Exactly once; 0 duplicate enrolments in live data |
| Onboarding | Interrupted onboarding recovery | COMPLETE | — | Resumable steps; demo "onboarding" account |
| Dashboard | Current path, real progress, Continue Learning, current course | COMPLETE | — | Values derived from the database; XP shown = ledger for 6/6 accounts |
| Dashboard | Weekly activity, recent activity, roadmap | COMPLETE | — | Phase 3/9 |
| Learning | Courses, modules, lessons, content blocks | COMPLETE | — | 13 block types rendered by one schema |
| Learning | Completion, prev/next, progress, prerequisites | COMPLETE | — | DB suite; direct writes to progress refused (live) |
| Assessments | Question types (single, multiple, true/false, short answer) | COMPLETE | — | Phase 5 |
| Assessments | Answer persistence, attempts, retakes | COMPLETE | — | Phase 5 |
| Assessments | Server-side scoring, pass/fail, completion integration | COMPLETE | — | Answer keys are in a table learners can't read; the quiz page payload contains no answer data (live) |
| SQL | Editor, schema explorer, results | COMPLETE | — | Engine ready in 641 ms in the browser |
| SQL | Isolated execution, read-only, limits | COMPLETE | — | Worker thread with SQLite in WebAssembly; query-only; 64 MB heap; 4 s timeout; 5,000-row cap; 26/26 attack checks |
| SQL | Training datasets | COMPLETE | — | ubuntu-logistics@1, mzansi-retail@1 |
| SQL | Challenge validation, hints, progress | COMPLETE | — | Signed grading; a forged pass is refused (live); 19 challenges |
| Projects | Excel project, Power BI project, datasets, downloads | COMPLETE | — | Files exist in private storage; read through signed, access-checked routes |
| Projects | Private uploads | PARTIAL | High | Secure, but a single request with no resume or retry; 50 MB Free-plan ceiling for PBIX |
| Projects | History, reviewer workflow, rubrics, feedback, resubmission | COMPLETE | — | Phase 7/10 E2E; self-review refused by the database (live) |
| Capstone | Prerequisites, datasets, deliverables, rubric, review, resubmission | COMPLETE | — | Phase 8 |
| Capstone | Path completion | COMPLETE | — | DB suite (eligibility re-checked server-side) |
| Gamification | XP, levels, streaks, achievements, badges | COMPLETE | — | Ledger = displayed; replaying sync adds 0 |
| Gamification | Duplicate prevention | COMPLETE | — | 0 duplicate awards or achievements in live data; unique keys |
| Certificates | Eligibility, generation, PDF, unique ID, verification, revocation | COMPLETE | — | Verification exposes only approved fields (live); unknown codes neutral; 128-bit codes |
| Admin | Curriculum, lessons, assessments, SQL, projects, review queue, learners, XP, achievements, certificates, audit log | COMPLETE | — | Phase 10 E2E |
| Admin | Mobile review queue | BROKEN at ≤375 px | Medium | Page scrolls horizontally (703 px) |
| Platform | Account deletion / data export | MISSING | High | No self-service or admin path |
| Platform | Privacy policy, terms, cookie notice | MISSING | Launch Blocker | No pages |
| Platform | Support/contact channel | MISSING | High | The `support_email` setting exists but is shown nowhere to learners |
| Platform | Monitoring / error tracking | MISSING | High (beta gate) | `console.error` only |
| Platform | Backups | MISSING | Launch Blocker | Free plan |
| Practice | "Topic quizzes" (old prototype) | PARTIAL | High | `/practice` and the footer link to the static `/prototype/…` pages, outside the platform |
| Content | Production curriculum | PARTIAL (seed/demo) | Launch Blocker | See Curriculum Readiness |

---

## Launch Blockers

**No security, authentication, learning-integrity or certificate launch blockers were found.** Every security gate in
the brief was tested and passed:

- no cross-learner access;
- no self-promotion to admin;
- no service-role key;
- no sandbox path to application data;
- no answer leakage;
- no public submission files;
- learners can't pass their own projects;
- no certificate without eligibility;
- the build passes;
- migrations build a clean database.

The following block **public launch**. LB-5 also blocks a beta.

| ID | Area | Issue | Phase | Effort |
|---|---|---|---|---|
| LB-1 | Curriculum | Launch curriculum is seed/demo depth. There are 28 lessons, mostly 450–2,100 characters (a few minutes of reading); Excel and Power BI have 3–4 lessons and no quiz; one draft stub lesson. | Content track (parallel to 11/12) | XL |
| LB-2 | Infrastructure | No backups: the hosted project is on the Supabase **Free** plan, which provides no managed backups or restore, and pauses inactive projects. Certificates, submissions and progress would be unrecoverable. | 11 (decide) / 12 (configure) | S + plan cost |
| LB-3 | Infrastructure / Auth | Production auth email is not configured. No custom SMTP exists in the repository. The dashboard setting couldn't be inspected from here; if it's still Supabase's default sender, its low hourly limit makes verification and reset unreliable at launch. | 12 | S |
| LB-4 | Legal / Privacy | No Privacy Policy, Terms of Use or POPIA notice, and no data-retention, deletion or cross-border statement. The database is in us-east-2, so learner data leaves South Africa. | 12 (with legal review) | M |
| LB-5 | Security / Data | Development accounts on the hosted project use a **password committed to the repository** (`supabase/dev/demo_learners.sql`). If this project becomes production, anyone can sign in as them. | 12 (fresh production project) or 11 (remove) | XS |

---

## High-Priority Issues

| ID | Area | Issue | Phase | Effort |
|---|---|---|---|---|
| H-1 | Infrastructure | **No environment separation.** One hosted project serves development, E2E tests and demo data. Create separate production and staging projects. | 11/12 | M |
| H-2 | Operations | **No monitoring or error tracking.** Server errors only reach the host's function logs via `console.error`; nothing alerts on failures, sandbox errors or storage errors. | 11 | M |
| H-3 | Projects | **Large uploads are fragile.** A single XHR PUT with a progress bar but no resume or retry; one network drop restarts a 45 MB PBIX. The Free-plan cap is 50 MB per object. Consider resumable (TUS) uploads and a plan with a higher cap. | 11 | M |
| H-4 | Security | **No malware scanning.** `scan_status` is always `not_scanned`; reviewers download learner files. Uploads are only checked for type, size and file signature. | 11 (scan) or documented acceptance for beta | M |
| H-5 | Security | **Rate limiting is thin and not shared between servers.** Only certificate verification is limited, in memory per instance. SQL submissions are limited in the database, and auth relies on Supabase's built-in limits. Upload requests, quiz starts, server grading (a 4 s worker each) and server actions in general have no limit, so the grader is a CPU denial-of-service vector. | 11 | M |
| H-6 | Security | **Leaked-password protection is disabled** (Supabase advisor). | 12 (setting) | XS |
| H-7 | Security | **No Content-Security-Policy or HSTS configured in the app.** `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy` are present. A CSP must allow the inline theme script, sql.js WebAssembly and Supabase hosts. | 11 | S |
| H-8 | Privacy | **No account deletion, data export or retention policy.** Deleting an auth user cascades away progress, attempts, submissions and certificates (16 cascade and 17 set-null foreign keys to `auth.users`), but leaves stored files and audit rows. | 11 (design) / 12 | M |
| H-9 | Operations | **No support channel.** `support_email` isn't displayed anywhere; there's no contact route for account problems. | 11/12 | XS |
| H-10 | Product | **Prototype links in production navigation.** The footer link "Practice prototype" and the `/practice` "Topic quizzes" card point to static prototype pages outside authentication and progress. | 11 | XS |
| H-11 | Testing | **No end-to-end tests or CI in the repository.** The browser and API attack scripts used across phases live in a scratch folder. There is no pipeline running type-check, lint, unit and database tests on push. | 11 | M |
| H-12 | Operations | **Review capacity and notifications.** Each completing learner needs at least 3 human reviews (Excel, Power BI, capstone), plus one per resubmission. Learners get no email when reviewed, and there's no reviewer assignment or turnaround target. | 11 (process) / post-launch (email) | S |
| H-13 | Operations | **No production admin.** The hosted project has 0 admins and 0 reviewers. | 12 | XS |

---

## Medium-Priority Issues

| ID | Area | Issue | Phase | Effort |
|---|---|---|---|---|
| M-1 | Responsive | `/admin/reviews` overflows to 703 px at 320 and 375 px: the table wrapper doesn't constrain it, because its grid parent lacks `min-w-0`. | 11 | XS |
| M-2 | Accessibility | Account-menu button label "Account menu for {name}" doesn't contain its visible text (WCAG 2.5.3 Label in Name, Level A). It's on every signed-in page. | 11 | XS |
| M-3 | Accessibility | Colour contrast below 4.5:1: dimmed (not earned) achievement cards (22 nodes) and the current lesson's subtitle in the lesson navigation. | 11 | S |
| M-4 | Security | `assessment_problems()` / `exercise_problems()` are SECURITY DEFINER and callable by any signed-in user. They reveal whether a given quiz or challenge ID exists and its validation problems, including question IDs. No answers are exposed, and IDs are random UUIDs. Revoke or add an admin check. | 11 | XS |
| M-5 | Auth | Registration returns "already registered" if Supabase reports `user_already_exists`. With email confirmations on (as configured), Supabase doesn't report it, so it isn't exploitable today; it would become user enumeration if confirmations were turned off. | 11 | XS |
| M-6 | Dependencies | `npm audit` reports **1 critical in a dev dependency only** (`cross-spawn` 7.0.x; Windows command injection). Production dependencies have 0 vulnerabilities. Run `npm audit fix`. | 11 | XS |
| M-7 | SEO | No `robots.txt`, sitemap, Open Graph or canonical metadata. Admin and verification pages are correctly `noindex`, and private pages redirect visitors to sign in. | 12 | S |
| M-8 | Operations | Logging is unstructured `console.error` with codes only (no PII, which is good). There are no request IDs, and the host's log retention is unknown. | 11 | S |
| M-9 | Infrastructure | Region us-east-2 for a South African audience: time to first byte was 170–500 ms from the test host. Choose the production region deliberately (latency versus POPIA cross-border transfer). | 12 | S (decision) |
| M-10 | Infrastructure | The brief assumes **Vercel**; the repository is configured for **Netlify** (`netlify.toml`). Pick one host and update docs, environment variables and auth URLs. | 12 | XS |
| M-11 | Testing | Only Chromium was tested. Firefox, Edge and Safari are **untested** (not installed in this environment). | 11 | S |
| M-12 | Content | Leftovers in the data: an archived legacy project ("Retail Sales Analysis") with no requirements, and a 49-character draft lesson ("Grouping and Aggregation"). | 12 cleanup | XS |
| M-13 | Admin | Non-admins opening admin pages get HTTP 200 "Access denied"/"Administrators only" rather than 403, and the page's queries still run (refused by the database). No data leaks; this was verified by inspecting payloads. | 11 | S |

---

## Low-Priority Issues

| ID | Area | Issue | Phase | Effort |
|---|---|---|---|---|
| L-1 | Database | 30 indexes are unused at today's volume (advisor). Keep them: they cover foreign keys and expected queries. | Post-launch | — |
| L-2 | Database | 3 tables have two permissive SELECT policies (minor planner cost). | Post-launch | XS |
| L-3 | Code | 9 `any` uses and 9 `eslint-disable` lines, mostly in generic admin child-table code. ESLint reports 0 errors and 0 warnings. | Post-launch | S |
| L-4 | Database | Unused columns `certificates.storage_path` and `certificates.course_id`. `user_streaks` is a cached copy of the streak calculation; the admin learner record shows the cached value, which can look stale for an inactive learner. | Post-launch | XS |
| L-5 | Admin UX | A reviewer can open the workspace for their own submission (actions are refused by the database). Hide it. | 11 | XS |
| L-6 | Dependencies | Minor updates available: supabase-js 2.120, sql.js 1.17, @types. Major versions (TypeScript 7, ESLint 10, @types/node 26) are deferred as risky. | Post-launch | S |
| L-7 | Data | Demo account names no longer match their state (e.g. `demo-new` has 12 completed lessons). Development data only. | 12 cleanup | — |

---

## Security Findings

**Authentication.**
- **Open redirects blocked:** `safeNextPath` rejects external, protocol-relative and backslash paths. Live test: `?next=https://evil.example/x` landed on `/dashboard`.
- **No enumeration via password reset:** the reset response is neutral. Sign-in errors are generic ("Incorrect email or password.").
- **Supabase rate-limit errors handled:** they map to a friendly message.
- **No duplicates:** 0 duplicate profiles or enrolments in the live data.
- **Signed-in users kept off the auth pages:** they are redirected away from `/login` and `/register`.
- **Gaps:** leaked-password protection is off (H-6), with a conditional enumeration path (M-5).

**RLS.**
- All 54 public tables have RLS enabled.
- **142 table policies and 6 storage policies.** Every policy permitting `true` is a read-only SELECT on configuration (prerequisites, settings, roles, levels, XP rules, file types). `platform_settings` holds no secrets.
- **All 89 SECURITY DEFINER functions** pin `search_path`.
- **Live cross-user test (learner A against learner B and a demo learner):** A couldn't read B's profile, preferences, tools, enrolment, progress, quiz attempts and answers, SQL attempts, hint reveals, submissions, file records, review scores, XP, achievements, certificates, reward events, notifications, learning days, streaks or roles. A also couldn't edit B's profile or pass B's submission.
- **Functions:** every attempt, submission, file, review and certificate function refused B's IDs.
- **Writes blocked:** direct writes to progress, enrolment status, XP, achievements, certificates, streak days, quiz attempts and SQL attempts were refused, as was a forged signed SQL pass.

**Admin security.**
- **Learners and reviewers:** a learner gets "Access denied" on all admin pages, and their payloads contain only the viewer's own email. Exports and admin certificate downloads return 404. Admin functions (report, role grant, XP adjustment, grader secret) are refused.
- **Reviewer scope:** limited to the review queue and workspace, and refused on all other admin pages. Self-review is refused ("You can't review your own submission").
- **Gaps:** M-4 and M-13.

**Service role.** No service-role key exists anywhere in the source, configuration or git history; `.env.example` states it isn't used. Elevated operations run as SECURITY DEFINER functions with role checks.

**Environment variables.**

| Variable | Class | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Public · production required | |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public · production required | |
| `NEXT_PUBLIC_SITE_URL` | Public · production required | |
| `SQL_GRADER_SECRET` | Private · production required | Server-only, never `NEXT_PUBLIC_`; absent from the client bundle (verified) |

No secrets were found in git history or seed files. Committed `.env.example` holds placeholders only, and `.env*.local` is ignored. The demo password (LB-5) is a development credential, not an infrastructure secret.

**SQL sandbox.**
- **Isolation:** queries run in a separate worker thread with an in-memory SQLite database built from the synthetic dataset only. The schema visible from the sandbox is the training tables only (verified).
- **Refused statements (21/21):** INSERT, UPDATE, DELETE, DROP, ALTER, CREATE, ATTACH, DETACH, PRAGMA, multiple statements, transactions, SAVEPOINT, VACUUM, REINDEX, `load_extension`, `readfile`/`writefile`, REPLACE, and a write inside a CTE.
- **Limits held:** an infinite recursive query stopped at about 4.1 s; a 200,000-row result was truncated at 5,000; a 1 GB zeroblob returned safely.
- **Errors:** malformed SQL returns the SQLite message with no stack trace.
- **Grading integrity:** results are signed with a server-only secret, so a forged pass is refused.
- **Gap:** no per-user limit on grading CPU (H-5).

**Uploads.**
- **Private buckets:** both buckets are private, with 50 MB limits and MIME allow-lists (6 types for submissions, 15 for resources).
- **Server-controlled paths:** the server generates submission paths (`user/project/submission/uuid.ext`). Learners can only upload to a registered pending path on their own draft; an unregistered path was refused (live).
- **Access controls (live):** A couldn't download, sign, list or delete B's file. The public URL returned 400 and a visitor was refused.
- **Content checks:** resource uploads have their file signature checked; a renamed `.exe` was rejected in Phase 10.
- **Size limit (live):** a 55 MB upload was refused by the bucket.
- **Gaps:** no malware scan (H-4); no resumable uploads (H-3).

**Assessments.**
- Keys live in `assessment_question_keys`, which learners can't read.
- The option correctness column is not selectable.
- The rendered in-progress quiz page (HTML and React server payload) contained no `is_correct`, correct-option, accepted-answer or explanation data.
- Scoring happens in `submit_assessment_attempt` (server).

**Certificates.**
- Learners can't insert or edit certificates.
- Verification returns only the number, holder name, path, completion and issue dates, issuer and status, plus the revocation date when revoked.
- Unknown codes get a neutral response; codes are 128-bit random; verification is rate limited per instance and not indexed.
- Revoked and superseded certificates show as not valid (Phase 9/10).
- PDFs are served `private, no-store`.

**Cache.** Private pages return `private, no-cache, no-store`. The file, certificate and export routes are `no-store`. Server-side `cache()` is request-scoped React memoisation, not shared between users.

**Malware scanning.** **Not implemented.** Uploaded files are **not** scanned. Recommendation: scan asynchronously after upload, using a scanning function or a third-party API, set `scan_status`, and block reviewer downloads until the file is clean. For a small invited beta, an explicitly accepted risk is reasonable if reviewers open files in a sandboxed environment.

---

## Database & Data Integrity

**Inventory.**

| Object | Count |
|---|---|
| Tables (public) | 54, all with RLS |
| Views | 0 |
| Functions | 102 (89 SECURITY DEFINER) |
| Triggers | 96 |
| Indexes | 167 |
| Foreign keys | 96 |
| Unique constraints | 26 |
| Check constraints | 167 |
| Policies | 142 table + 6 storage |
| Buckets | 2, both private |
| Migrations | 18, ordered |

**Migrations.**
- `scripts/test-db.sh` builds a fresh database from all 18 migrations plus seeds and runs 540 checks; this passed during this assessment.
- The hosted project's migration history matches the repository.
- Seeds are separate files (`seed*.sql`; `dev/demo_learners.sql` is development-only).
- No undocumented manual edits are required except per-environment secrets (`private.server_secrets.sql_grader`) and the first admin.
- Migrations are not idempotent as a whole; that's normal for ordered migrations. The seeds are re-runnable.

**Integrity checks against live data. Every check returned 0 inconsistencies:**
- duplicate enrolments, lesson progress, XP awards (per event), achievements or active certificates;
- course progress outside 0–100 or completed > total;
- progress without a profile;
- submitted without files;
- passed without reviewer;
- certificate without a completed enrolment;
- failed reward events (78 processed).

The XP ledger equals the displayed total for all 6 accounts with data.

**Schema observations:**
- unused columns (L-4);
- a cached `user_streaks` copy alongside `learning_days` (L-4);
- cascade deletes to `auth.users` are intentional but need a retention decision before account deletion is offered (H-8);
- no missing foreign-key indexes (advisor);
- naming is consistent.

**Fresh production database plan:**
1. Create a new project in the chosen region on a paid plan.
2. Run `supabase db push` (all migrations).
3. Run `seed.sql`, `seed_sql.sql`, `seed_projects.sql` and `seed_project_data.sql` once the launch curriculum replaces the demo content.
4. Upload resource files.
5. Set the grader secret.
6. Create the first admin with the documented one-line SQL.
7. **Do not** run `dev/demo_learners.sql`.

---

## Performance

Production build, Chromium, test host to Supabase us-east-2. These timings are indicative; they were not measured from South Africa.

| Route | TTFB ms | DOMContentLoaded ms | Requests |
|---|---|---|---|
| `/` | 218 | 238 | 26 |
| `/login` | 436 | 923 | 34 |
| `/dashboard` | 232 | 785 | 35 |
| `/learn/data-analyst` (roadmap) | 253 | 527 | 36 |
| Course page | 235 | 662 | 41 |
| Lesson page | 256 | 764 | 40 |
| Quiz lesson | 257 | 757 | 41 |
| `/practice/sql` | 278 | 313 | 24 |
| `/projects` | 246 | 702 | 29 |
| `/admin` | 204 | 229 | 62 |
| `/verify/:code` | 213 | 235 | 27 |

**Client and sandbox:**
- The largest client JavaScript chunk is 70 KB gzipped; all static chunks total 1.3 MB uncompressed.
- The SQL engine WebAssembly is 685 KB, loaded only by SQL pages; the browser engine was ready in 641 ms.
- Server grading takes 60–90 ms per run including engine start (SELECT, JOIN and GROUP BY were all in this range).
- The timeout fires at about 4 s.

**Concerns:**
- every page is server-rendered on demand with several sequential Supabase calls, so latency is dominated by the region (M-9);
- `/login` and `/register` are slowest at about 900 ms DOMContentLoaded;
- no N+1 patterns were found; the services fetch flat lists and assemble them.

No images are heavy (the public folder holds only SVG/icons).

---

## Accessibility

**Method:** axe-core run against WCAG 2.0/2.1/2.2 A and AA rules on 19 pages, a keyboard pass on the dashboard, and inspection of the code.

**Findings:**
- M-2: label in name, on every signed-in page.
- M-3: colour contrast on dimmed achievements and the current-lesson subtitle.

**Passed:**
- The skip link comes first in tab order and every focused element had a visible focus style.
- Landmarks and headings are in place.
- Form errors are linked to their fields (`aria-describedby`) and announced (`role=alert`/`status`).
- Confirmation dialogs use the native `<dialog>`, which manages focus.
- Tables have captions and header scopes; images need alt text by schema.

**Not manually tested:**
- screen readers (NVDA, VoiceOver);
- operating the SQL editor and file upload by keyboard alone;
- 200% zoom and reflow.

Those belong in Phase 11.

---

## Responsive & Browser Testing

**Widths 320, 375, 768, 1280 and 1920 px, on 19 pages:** only `/admin/reviews` overflows the page horizontally (M-1). Internal scrolling inside code and result areas is acceptable and was not counted.

**Browsers.**

| Browser | Status |
|---|---|
| Chromium (Playwright build) | Tested |
| Chrome | Same engine; not separately tested |
| Edge | Not tested |
| Firefox | Not tested |
| Safari / iOS | Not tested |

Priority areas to test in those browsers are file uploads (XHR progress), the SQL WebAssembly worker, PDF download and auth cookies.

---

## Curriculum Readiness

Content-state key: **Production Ready** · **Needs Editing** · **Seed/Demo Only** · **Missing**.

| Course | Modules | Lessons (published) | Quizzes (questions) | SQL challenges | Projects | Resources | Average lesson size | State |
|---|---|---|---|---|---|---|---|---|
| Data Fundamentals | 2 | 9 (9) | 2 (13) | 0 | 0 | 2 | 1,082 chars | Seed/Demo Only: well structured but brief |
| Excel for Data Analysis | 2 | 4 (4) | 0 | 0 | 1 | 1 | 493 chars | Seed/Demo Only: 3 short lessons, no quiz |
| SQL for Data Analysis | 2 | 10 (9) | 1 (7) | 19 | 0 | 1 | 872 chars | Needs Editing: challenges are real; lessons thin; one draft stub |
| Power BI | 2 | 3 (3) | 0 | 0 | 1 | 3 | 450 chars | Seed/Demo Only: 2 short lessons, no quiz |
| Data Analyst Capstone | 1 | 2 (2) | 0 | 0 | 1 | 6 | 747 chars | Needs Editing: brief, data, rubric and reviewer guidance are substantial |

**Projects:**

| Project | Requirements | Deliverables | Rubric criteria | Reviewer guide |
|---|---|---|---|---|
| Excel: Mzansi Retail | 17 | 1 | 5 | 3,080 chars |
| Power BI: Ubuntu Logistics | 13 | 3 | 6 | 2,600 chars |
| Capstone: Mzansi Commerce | 13 | 5 | 6 | 4,618 chars |

These are the most launch-ready content.

**Content quality.**
- **Checked:** no broken resources (all 12 resource files exist and are served), no placeholder text, no empty published lessons.
- **Main defect:** depth. Lesson estimates (10–15 min) overstate 450–1,000-character lessons.
- **Not done:** a full spelling, grammar and correctness edit of every lesson and quiz question. It is in the Phase 12 content checklist.

---

## Dataset Readiness

| Dataset | Status | Validation |
|---|---|---|
| Excel: Mzansi Retail Sales 2025 (xlsx, 227 KB) | Present in private storage | Generated by `scripts/project-content`; reconciled in Phase 7 |
| SQL: ubuntu-logistics@1 and mzansi-retail@1 (bundled, 32 KB and 24 KB of SQL) | Present; versioned; checksum-protected | Sandbox queries verified (JOIN, GROUP BY, 300 shipments, 5 retail tables) |
| Power BI: Ubuntu Logistics CSVs (shipments 4,800 rows, customers 120, branches 10) | Present | Date ranges 2025; foreign keys consistent (Phase 7) |
| Capstone: Mzansi Commerce v1 (sqlite 1.36 MB + 5 CSVs; 15,036 sales, 3,200 customers, 40 products, 14 branches, 1,015 returns) | Present | Period 1 Jan–31 Dec 2025. Deliberate defects are documented in the reviewer guide: 36 duplicate sales, 490 blank customers, 9 orphan returns. Financial formulas are documented. |

**Personal data:** no real personal data was found. There are no email addresses; customer records hold only an ID, segment, province, sign-up date and channel.

---

## Project & Review Readiness

**Workflow:** the Excel, Power BI and capstone workflows are complete. Phase 7/8/10 end-to-end runs covered submit, changes requested, resubmit, pass, history, rubric scoring, critical-requirement checks and declarations.

**Operational gaps:**
- large-upload resilience (H-3);
- malware scanning (H-4);
- no review notifications;
- review capacity (H-12).

**Review capacity.** A completing learner generates **at least 3 reviews**: Excel, Power BI and the capstone. With an average of one resubmission each, that's about 6. For a 20-learner beta, plan for **60–120 reviews** spread over the cohort's pace.

**Recommendation:** one named reviewer per project, a stated turnaround (for example, 3 working days), and a weekly check of the oldest wait time on the admin dashboard. No AI grading is needed.

---

## Certificate Readiness

**Status:** issuance, PDF, verification, revocation and reissue are complete and tested.

**Controls tested:**
- eligibility re-checked in the database;
- issuance is idempotent and numbers are unique;
- name and path are snapshots;
- the PDF is byte-stable;
- public verification shows minimal fields.

**Production needs:**
- the issuer name and support email set in Admin → Settings;
- the production domain in `NEXT_PUBLIC_SITE_URL`, because verification URLs are printed on the PDFs (so set the domain before the first real certificate);
- backups (LB-2).

---

## Admin Readiness

**Complete:**
- the CMS for paths, courses, modules, lessons, blocks and preview;
- assessments and keys;
- SQL challenges, with sandbox-tested validation;
- projects and the capstone;
- the review queue;
- learner records with audited corrections;
- XP, levels and achievements;
- certificates;
- the immutable audit log;
- reports and CSV exports.

**Gaps:**
- M-1 (mobile review queue);
- M-13 (status code);
- L-5 (own-submission workspace);
- datasets can only be added with the build script.

---

## Testing Coverage

| Area | Automated in repository | Manual / E2E evidence |
|---|---|---|
| Authentication | Unit: schemas and onboarding; none of the sign-in flows | Phase 2 E2E (scratch scripts) |
| RLS / security | **DB suite: 540 checks** across every phase | Live attack runs this audit (129 checks) |
| Progress | DB suite + unit | Phase 3/4 E2E |
| Assessments | DB suite + 9 unit tests | Phase 5 E2E |
| SQL | 13 unit tests (policy, compare, executor) + DB suite | 26 sandbox checks this audit |
| Projects / capstone | 15 unit tests + DB suite | Phase 7/8/10 E2E |
| Rewards / certificates | 16 unit tests + DB suite | Phase 9 E2E |
| Admin | 7 unit tests + DB suite | Phase 10 E2E |

**Baseline:**
- TypeScript: 0 errors.
- ESLint: 0 errors, 0 warnings.
- Unit tests: 91/91.
- DB checks: 540/540.
- Production build: passes.

**Gaps:**
- no browser E2E in the repository and no CI (H-11);
- no automated auth-flow tests;
- no cross-browser coverage;
- no load testing.

---

## Infrastructure Readiness

| Component | State |
|---|---|
| Supabase | One Free-plan project (us-east-2) used for everything. Migrations are in sync; advisor shows no unexpected security issues. No admin yet. Needs a paid production project and a staging project. |
| Hosting | Configured for **Netlify** (`netlify.toml`, Node 22). Required environment variables are documented. `SQL_GRADER_SECRET` and `NEXT_PUBLIC_SITE_URL` are not yet confirmed on the host. The brief assumes Vercel; decide (M-10). |
| Storage | Two private buckets with limits and allow-lists. 12 resource files (about 3.7 MB). The 50 MB per-file Free-plan cap limits PBIX. |
| Email | Supabase Auth email; no custom SMTP in the repository; production sender not verified (LB-3). |
| Environment configuration | 4 variables, correctly split between public and private. `.env.example` is clean and current. |
| Monitoring | None (H-2). |
| Backups | None on the Free plan (LB-2); restore never tested. Uploads in Storage need their own backup consideration. Certificates are database rows, regenerated as PDFs on demand, so the database backup covers them. |

---

## Privacy & Legal Readiness

This is not legal advice, and these items need professional review.

**Data the platform processes:** name, email, learning goals and experience, progress, assessment results, SQL text, project files, reviewer feedback, XP and achievements, certificates (name published on verification), and the admin audit trail (actor IDs).

**Required for Phase 12:**
- Privacy Policy and Terms of Use, written for **POPIA**: lawful basis, an information officer, data-subject rights and cross-border transfer (the database is in the US).
- A notice that certificate verification is public by code.
- Data retention and account deletion (H-8).
- A list of processors: Supabase and the host, plus an SMTP provider once chosen.

**Cookies and tracking:**
- Only Supabase auth cookies (strictly necessary) and a theme preference are used.
- There is **no analytics or tracking script** and no third-party embeds.
- A consent banner is therefore **not** currently required; a cookie section in the privacy policy is.

---

## Development/Test Data Cleanup

| Item | Classification |
|---|---|
| 6 `demo-*@thecodecorner.test` accounts with progress, XP, achievements, attempts; password in the repository | **Remove before launch** (never create in production) |
| Audit-log rows from Phase 10 testing (79; cannot be deleted by design) | Stay in this project; production starts clean |
| Archived "Retail Sales Analysis" project; draft stub lesson "Grouping and Aggregation" | Remove or replace before launch |
| Seed curriculum (28 lessons, 3 quizzes, 19 challenges, 3 projects) | **Replace before launch** (lessons); keep projects, challenges and datasets as the production seed after editing |
| Dataset and resource files, 12 objects | Production seed |
| Achievement, level and XP-rule definitions | Keep in production |
| Owner's own personal account (1, not a test account) | Keep; promote to admin |
| Static `/prototype/…` pages and links | Remove before launch (H-10) |
| Test submissions, files, certificates | None present (0/0/0) |

---

## Production Configuration Checklist

Values marked ⟨…⟩ must be supplied by you; none were invented.

**Supabase (production project):**
1. Paid plan with backups (point-in-time recovery if affordable).
2. Region: ⟨decision⟩.
3. Apply migrations.
4. Load the launch seed.
5. Upload resources.
6. `private.server_secrets.sql_grader` set to the production secret.
7. Auth Site URL `https://⟨production domain⟩`; redirect URLs `https://⟨production domain⟩/auth/confirm` plus any preview domain.
8. Email confirmations ON.
9. Leaked-password protection ON.
10. Custom SMTP: ⟨provider⟩, sender ⟨address on own domain⟩, with SPF/DKIM/DMARC.
11. Storage limits reviewed for PBIX.
12. First admin created via the documented SQL.

**Hosting (Netlify, or Vercel if chosen):**
1. Site/project created.
2. `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL=https://⟨production domain⟩` and `SQL_GRADER_SECRET` set.
3. Node 22.
4. Custom domain ⟨production domain to be configured⟩, with DNS (A/CNAME or ALIAS) and HTTPS.
5. HSTS and CSP headers (H-7).

**SQL playground:** no extra runtime configuration is needed. sql.js runs in a Node worker thread (already included in the server bundle) and the browser WebAssembly is served from `/public/sql`. Verify the server worker works on the chosen host's function runtime: this needs a deployed smoke test.

**Certificates:** no storage is needed. Verification URLs use `NEXT_PUBLIC_SITE_URL`, so set it before issuing.

**Operations:**
- a support address ⟨to be supplied⟩ in Admin → Settings, shown in the footer;
- monitoring ⟨tool to be chosen⟩;
- reviewers named.

---

## Risk Register

| Risk | Likelihood | Impact | Mitigation | Owner / action type |
|---|---|---|---|---|
| Data loss with no backups | Medium | Severe | Paid plan with backups; tested restore | Owner: configuration |
| Auth email not delivered (default sender limits) | High at launch | High | Custom SMTP on own domain | Owner: configuration |
| Incomplete curriculum disappoints learners | Certain today | High | Content track; beta with clearly labelled scope | Content author |
| PBIX upload failure (size or network) | Medium | Medium | Resumable uploads, higher cap, guidance on file size | Phase 11: engineering |
| Malicious file reaches a reviewer | Low | High | Scanning; reviewers open files in an isolated VM | Phase 11 / process |
| Grader or upload abuse (CPU or storage) | Low (beta) / Medium (public) | Medium | Per-user, shared rate limits; quotas | Phase 11: engineering |
| Learner data exposure | Low (tested) | Severe | Keep DB suite and attack scripts in CI | Phase 11: tests |
| Review backlog | Medium | Medium | Named reviewers, turnaround target, dashboard wait-time check, review emails later | Owner: process |
| Broken certificate issuance | Low (tested) | High | Smoke test in staging; backups | Phase 12 smoke test |
| Unnoticed production errors | High (no monitoring) | Medium | Error tracking and uptime check | Phase 11 |
| POPIA non-compliance | Medium | High | Legal review; policies; deletion and retention | Owner + legal |
| Costs rise (storage and bandwidth from PBIX and datasets, plan upgrades, SMTP) | Medium | Medium | Measure storage and egress in beta; set alerts | Owner |

---

## Phase 11 Recommended Scope

In priority order:

1. **Environment separation:** create staging and production projects; stop testing on production; make demo learners staging-only (LB-5, H-1).
2. **Monitoring and structured error logging:** server, sandbox and storage failures; uptime check (H-2, M-8).
3. **Rate limiting** with a shared store (auth-adjacent actions, grading, upload requests, quiz starts, verification) (H-5).
4. **Upload hardening:** resumable or retrying uploads; malware-scan pipeline using `scan_status`; reviewer download gating (H-3, H-4).
5. **Security headers:** a tested CSP, and HSTS (H-7).
6. **Small security fixes:** restrict `assessment_problems`/`exercise_problems` (M-4); neutral registration response (M-5); return 403 on admin pages (M-13); `npm audit fix` (M-6).
7. **Account deletion and data export design**, plus the retention policy hooks (H-8).
8. **Accessibility and responsive fixes:** M-1, M-2, M-3; screen-reader, zoom and keyboard pass on the SQL editor and uploads.
9. **CI pipeline:** type-check, lint, unit, DB suite and browser E2E (learner, admin, reviewer, attack scripts) moved into the repository (H-11); cross-browser runs (M-11).
10. **Product clean-up:** remove the prototype links (H-10); show the support contact (H-9); hide the own-submission workspace (L-5).
11. **Backup and restore runbook,** including Storage objects; perform one test restore in staging.

---

## Phase 12 Recommended Scope

In dependency order:

1. Hosting decision (Netlify or Vercel) and production domain ⟨to be supplied⟩.
2. Production Supabase project: paid plan, region, backups enabled.
3. Run migrations, set the grader secret, configure storage.
4. Auth: Site URL and redirect URLs, confirmations, leaked-password protection, custom SMTP with domain records; test verification and reset emails end to end.
5. Hosting environment variables, domain, DNS, HTTPS, headers.
6. Legal and privacy pages (after professional review), support channel, footer links; SEO basics (robots, sitemap, Open Graph) for public pages only.
7. Launch curriculum loaded (replacing the seed); resource files uploaded; content QA.
8. Create the production admin through the controlled process (below), and named reviewers.
9. Staging acceptance: full learner, admin and reviewer E2E with non-production data.
10. Production smoke test using one internal account, which is then removed or kept as staff; go-live checklist; rollback plan (redeploy the previous build; restore from backup; migrations are forward-only, so take a backup before each).

**Admin account plan.** No credentials are hard-coded and there are no default passwords:
1. You register through the live site with your own email.
2. You verify the email.
3. One SQL statement is run in the Supabase SQL editor by the project owner: `insert into public.user_roles (user_id, role_id) select id, 'admin' from auth.users where email = '<your email>';`.
4. All later role grants go through Admin → Learners → Roles, which is audited.

---

## Post-Launch Backlog

Not required for launch:

- review and certificate email notifications;
- reviewer assignment and SLA tracking;
- an in-app dataset manager;
- rich text and media uploads in the block editor;
- live collaborative editing;
- report charts and date ranges;
- AI tutor;
- additional paths (cybersecurity, cloud, programming);
- public learner portfolios;
- community features;
- subscriptions and payments;
- mobile app;
- employer portal;
- instructor marketplace;
- advanced analytics;
- automated assignment assistance.

---

## Readiness Scorecard

| Area | Rating | Basis |
|---|---|---|
| Functionality | **Ready** | All MVP workflows complete; small defects only |
| Security | **Needs Work** | No exposures found; rate limiting, CSP/HSTS, malware scanning and leaked-password protection outstanding |
| Data Integrity | **Ready** | 0 inconsistencies; ledger reconciles; constraints and triggers enforce integrity |
| Curriculum | **Not Ready** | Seed/demo depth (LB-1) |
| Accessibility | **Needs Work** | 2 axe issues across the site; no screen-reader testing |
| Performance | **Needs Work** | Acceptable in tests; region latency for South African learners unmeasured |
| Infrastructure | **Not Ready** | Free plan, no backups, shared environment, email sender unverified |
| Operations | **Not Ready** | No monitoring, support channel or review process |
| Privacy/Legal | **Not Ready** | No policies; deletion and retention undefined |
| Testing | **Needs Work** | Strong DB and unit coverage; no E2E or CI in the repository; one browser |

---

## Final Recommendation

**READY FOR PHASE 11 HARDENING.**

**Why not "controlled beta":** no security launch blockers were found, but beta criteria require backups, monitoring, a support channel and a complete beta curriculum, and none exist yet. The demo accounts with a published password also share the only hosted project.

**Why not "not ready for hardening":** the core MVP is fully implemented and its security model held up under direct attack.

With Phase 11 items 1–4 plus backups, support and a beta-sized curriculum, a **controlled beta** becomes realistic. Public launch additionally needs the full curriculum, legal pages, a custom email sender and the Phase 12 production setup.

---

### Appendix: minor fixes made during the assessment

None. No application code, schema or configuration was changed. All test fixtures created on the hosted project
(2 temporary learners, their submissions and files, 1 test certificate, and temporary admin/reviewer roles) were
deleted, and the final counts were verified.
