# The Code Corner

An online IT learning platform: structured **learning paths → courses → modules → lessons**, with
progress tracking, XP, streaks and achievements. The first path is **Data Analyst**; the
architecture supports any number of paths.

**Stack:** Next.js 16 (App Router, TypeScript) · Tailwind CSS 4 · Supabase (Postgres, Auth, Storage, RLS) · deployable to Vercel.

**Status:** Phases 1–3 are complete: platform foundation, authentication & onboarding, and the learner dashboard & Data Analyst roadmap. See [What exists today](#what-exists-today).

---

## Quick start

```bash
npm install
cp .env.example .env.local      # fill in your Supabase URL + anon key
npm run dev                     # http://localhost:3000
```

Then set up the database ([Supabase setup](#supabase-setup)) and make yourself an admin.

| Script | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js (syncs the design system into the prototype first) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (Next.js core-web-vitals + TypeScript rules) |
| `npm test` | Unit tests for progress/lock logic, content parsing and redirect safety |
| `npm run test:db` | Migrations + seed + 209 RLS/progress/onboarding/lesson/assessment/SQL checks on a plain PostgreSQL server ([details](supabase/tests/README.md)) |
| `npm run check` | typecheck + lint + build |

## Environment variables

| Variable | Where | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API | Required |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | same (anon / publishable key) | Required. Safe in the browser: all data is protected by RLS |
| `NEXT_PUBLIC_SITE_URL` | your site's base URL | Used in auth email links and printed in certificate verification links. `http://localhost:3000` locally |

The **service-role key is not used** anywhere in Phase 1. Never prefix it with `NEXT_PUBLIC_`.
On Vercel, add the three variables under Project → Settings → Environment Variables.

## Deploying

**Netlify:** `netlify.toml` holds the build settings (`npm run build`, Node 22). Import the repo in
Netlify, add `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `NEXT_PUBLIC_SITE_URL`
(your Netlify URL) as environment variables, and deploy. Then add `https://<your-site>.netlify.app/**`
to Supabase → Authentication → URL Configuration → Redirect URLs.

**Vercel** works the same way with no config file.

## Supabase setup

> **SQL grading (Phase 6)** needs `SQL_GRADER_SECRET` in the app's environment (e.g. Netlify → Site
> configuration → Environment variables) and the same value in the database. Set it in the database
> either with `scripts/push-sql-content.mjs` (reads it from `.env.local`, signed in as an admin) or in
> the SQL Editor: `insert into private.server_secrets (name, value) values ('sql_grader', '<the same value>')
> on conflict (name) do update set value = excluded.value;`

1. **Apply the schema.** Either:
   - CLI: `npx supabase link --project-ref <ref>` then `npx supabase db push`, or
   - Dashboard → SQL Editor: run each file in `supabase/migrations/` in order.
   (Already applied to the `thecodecorner` project, together with the seed.)
2. **Load the demo curriculum** (development only): run `supabase/seed.sql` in the SQL Editor.
   It's safe to re-run (it refreshes the demo lessons' content and order).
   Then upload the demo resource files: `ADMIN_EMAIL=… ADMIN_PASSWORD=… node --env-file=.env.local scripts/upload-dev-resources.mjs`
   (an admin account is needed; the files are in `supabase/dev/resources/`).
3. **Auth settings** (Dashboard → Authentication). See [Authentication setup](#authentication-setup) below.
4. **Make yourself an admin** after registering through the site (the only role change done in SQL;
   after that, grant admin or reviewer from **Admin → Learners → a learner → Roles**, which is audited):
   ```sql
   insert into public.user_roles (user_id, role_id)
   select id, 'admin' from auth.users where email = 'you@example.com';
   ```
5. Prerequisites are enforced for learners (Phase 3). Administrators bypass locks, so test
   later courses while signed in as an admin rather than switching prerequisites off.

## Authentication setup

**URL Configuration** (Authentication → URL Configuration)
- Site URL: your production URL (e.g. `https://thecodecorner.example`), or `http://localhost:3000` while developing.
- Redirect URLs: add `http://localhost:3000/**` and `https://<your-domain>/**`. Email links come back to
  `/auth/confirm?next=…`, and the wildcard also allows those query strings.

**Email confirmation** (Authentication → Providers → Email): "Confirm email" is **on** for this project, and the
app supports it. Learners confirm, then go straight to onboarding. With it off, they go straight to onboarding
after registering.

**Email delivery:** Supabase's built-in mailer is rate-limited to a handful of emails per hour for the whole
project. That's fine for testing, not for launch. Set up custom SMTP (Authentication → Emails → SMTP settings;
e.g. Resend, Postmark, Amazon SES) and raise the email rate limit (Authentication → Rate Limits).

**Email templates (recommended):** the default templates work when the learner opens the link in the same
browser they registered in. To make links work in *any* browser or device, change the link in these templates
(Authentication → Emails → Templates):
- *Confirm signup*: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/onboarding`
- *Reset password*: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password`

### Flows

| Flow | Path |
| --- | --- |
| Register | `/register` (first name, last name, email, password ×2) → "check your inbox" (or straight to onboarding if confirmation is off). Resend link available. |
| Confirm email | email link → `/auth/confirm` → profile ensured (idempotent) → `/onboarding` (or dashboard if already onboarded) |
| Sign in | `/login` → learner not onboarded → `/onboarding`; learner → `/dashboard` (or the page they asked for); admin → `/admin` |
| Forgot password | `/forgot-password` → same reply whether or not the email exists → email link → `/auth/confirm` → `/reset-password` → new password → **signed out everywhere** → `/login?reset=success` |
| Sign out | account menu → session ended → `/login?signed_out=1`; protected pages (and the back button) redirect to sign-in |
| Onboarding | `/onboarding` → welcome → goal → experience → tools → weekly time → enrolled in Data Analyst → `/dashboard?welcome=1`. Answers are saved per step; returning learners resume where they stopped. |

Sessions live in HTTP-only cookies (`@supabase/ssr`), are refreshed by `src/proxy.ts` on each request and
verified server-side with `auth.getUser()`. Nothing in `localStorage` is trusted for auth.

## Dashboard & progress (Phase 3)

All progress logic lives in two pure modules, used by the dashboard, path, course and lesson
pages and covered by `tests/unit/dashboard.test.mts`:

- `src/server/progress/compute.ts`: `computePathProgress()` returns lesson/module/course
  states, course status (`locked | available | in_progress | completed`), percentages,
  completed-course counts, the Continue Learning lesson, the lesson after it and the next course.
- `src/server/progress/insights.ts`: recent activity, the weekly activity summary and the
  dashboard message (deterministic).

| Rule | Definition |
| --- | --- |
| Counted content | Published lessons in published modules/courses with `is_required = true` |
| Course progress | completed required lessons ÷ required lessons (rounded, 0–100) |
| Path progress | completed required lessons ÷ required lessons across the path |
| Course completed | has required lessons and all are complete. A course with none never blocks the next one |
| Locked | prerequisites enforced and a prerequisite course isn't complete (admins bypass) |
| Continue Learning | most recently viewed started-but-unfinished lesson that's unlocked; otherwise the first incomplete required lesson in curriculum order |
| Weekly target | active learning days (Mon–Sun, learner time zone) vs `weekly_learning_targets.target_active_days`. Study time is never claimed |

The database enforces the same rules (`start_lesson` / `complete_lesson`), so locked lessons
can't be opened or completed by changing URLs or sending API requests.

### Demo learners (development only)

`supabase/dev/demo_learners.sql` creates six `@thecodecorner.test` accounts (with a password
you set at the top of the script; it refuses to run on a database marked `production`) at different stages of the path (new, returning, first course done, path
done, missing enrolment, onboarding unfinished). Remove them with
`delete from auth.users where email like 'demo-%@thecodecorner.test';`.

## Lesson engine (Phase 4)

The engine is path-agnostic: everything comes from the curriculum tables, so a new path only
needs content.

- **Routes**: `/learn/[path]/[course]` and `/learn/[path]/[course]/[module]/[lesson]`. Slugs are
  resolved through the whole hierarchy (`src/lib/curriculum/navigation.ts`), so a lesson under
  the wrong module or course is a 404.
- **Content**: `lessons.content` is an ordered JSON array of typed blocks validated with zod
  (`src/lib/content/blocks.ts`): heading, paragraph (inline `**bold**`, `*italic*`, `` `code` ``),
  list, callout, code, table, key_terms, example, image, video, link, resources. Content is never
  rendered as HTML; URLs must be https; videos embed only from YouTube (nocookie) / Vimeo by id.
  Invalid blocks are skipped; a lesson with no valid blocks shows a "coming soon" state and can't be completed.
- **Lesson types**: reading, video, practical, resource, mixed (exercise/quiz/project reserved).
  **Completion strategy**: `lessons.completion_type` (manual / assessment / challenge / project);
  only manual lessons can be completed with "Mark as complete".
- **Progress**: `start_lesson()` creates one row per learner + lesson (`started_at`) and refreshes
  `last_viewed_at` at most once a minute; `complete_lesson()` is idempotent (advisory lock, keeps
  the original `completed_at`). Module/course/path progress is derived by `computePathProgress()`.
- **Navigation**: previous/next follow curriculum order across modules and courses; a next lesson in
  a locked course is shown but not linked. Completing a course shows a hand-off (continue / roadmap /
  review); the last lesson of the path shows a path-complete state.
- **Resources**: `lesson_resources` (file or link, format, MIME type, size). Files live in the private
  `learning-resources` bucket; `/downloads/[id]` checks access and redirects to a 60-second signed URL.
  The storage policy only allows downloads of files attached to lessons the learner can access.

## Assessments (Phase 5)

Assessments extend the Phase 1 quiz tables (renamed `assessments`, `assessment_questions`,
`assessment_question_keys`, `assessment_attempts`) plus `assessment_question_options` and
`assessment_attempt_questions`. An assessment belongs to exactly one lesson, module or course;
the UI currently uses lesson assessments.

- **Answer security**: options and questions are readable; correctness lives only in the
  admin-only `assessment_question_keys`. Learners never read attempt snapshots directly: the
  database function `get_assessment_attempt()` returns them and only adds answers/explanations
  after submission when `show_answers_after_submission` / `show_explanations` allow it.
- **Attempts**: `start_assessment_attempt()` resumes the active attempt or creates the next
  numbered one (advisory lock + one-active-attempt unique index), enforcing enrolment, locks,
  `max_attempts` and validity. Questions/options (shuffled once if configured) and the answer key
  are snapshotted per attempt, so later curriculum edits don't change history.
- **Saving**: `save_assessment_answer()` saves each answer as it changes (choices immediately,
  short answers on pause/blur); option ids are validated against the attempt's snapshot.
- **Scoring** (`submit_assessment_attempt()`, idempotent, one transaction): single choice and
  true/false need the one correct option; multiple response needs exactly the correct set (no
  partial credit); short answers match an accepted answer after trimming, collapsing spaces and
  (unless case-sensitive) lower-casing. `percent = round(earned / available × 100, 2)`;
  passed when `percent >= pass_mark_percent`, and the stored 2-dp value is what's displayed.
- **Completion**: lessons with `completion_type = 'assessment'` complete when every required
  published assessment on them has a passing attempt (or, if none is required, any is passed).
  A later failed retake never undoes it. Optional quizzes never complete lessons.
- **Time limits**: `expires_at` is set from the server's start time; the UI counts down using
  the server clock and auto-submits at zero; the database also scores expired attempts on the
  next request (save, open or start), so closing the browser can't extend the time.

## SQL playground & challenges (Phase 6)

**Learner SQL never runs in the Supabase database.** It runs in **sql.js 1.15.2** (SQLite compiled to
WebAssembly) against disposable in-memory copies of synthetic training datasets:

| | Where | Purpose |
| --- | --- | --- |
| Run query / playground / lesson practice | Web Worker in the learner's browser (`public/sql/sql-worker.js`) | Practice only, never graded |
| Submit challenge | Node worker thread on the app server (`src/server/sql/executor.ts`) | Trusted grading |

- **Safety layers**: statement policy (`src/lib/sql/policy.ts`: one statement, SELECT/WITH/VALUES only,
  tokeniser-based so comments/strings can't hide keywords, blocks writes, DDL, PRAGMA, ATTACH,
  transactions, system tables) → fresh in-memory database per execution → `PRAGMA query_only`,
  `trusted_schema = OFF`, 64 MB heap limit → worker terminated on timeout. No credentials, network
  client or environment variables exist inside the sandbox.
- **Limits**: 5 000 characters; 200 rows shown (5 000 read for grading); 1 000 characters per cell;
  5 s in the browser, 4 s on the server (plus engine start-up); one query at a time per page and
  one grading run per learner per server instance; 10 graded submissions per learner per minute.
- **Datasets**: generated deterministically by `scripts/sql-content/datasets.mjs` (Ubuntu Logistics v1,
  Mzansi Retail v1, all synthetic). `npm run content:sql` writes `public/datasets/*.sql` (browser),
  `src/server/sql/datasets.generated.ts` (server) and the metadata/challenges seed. Each dataset
  row stores a SHA-256 checksum; grading refuses to run if the bundled dataset differs.
- **Challenges** extend the Phase 1 `exercises` table (`exercise_type = 'sql'`); expected results,
  model solutions and comparison settings stay in the admin-only `exercise_solutions`. Expected
  results are generated by running the solution with the same engine, and every challenge is
  self-tested at build time (alternative solutions must pass, known wrong answers must fail with
  the stated feedback).
- **Validation** (`src/lib/sql/compare.ts`, server-side): compares results, never SQL text. Columns
  matched by name (aliases enforced) or position; extra columns rejected unless allowed; row order
  checked only when the task asks for it; duplicates count unless configured; NULL is distinct from
  '', 0 and 'NULL'; numbers within a configurable tolerance (default 0.005); text case-sensitive by
  default. Feedback is deterministic (missing column, row counts, duplicates, order, NULLs, value
  mismatch) and never reveals expected values.
- **Trust**: the grading server action talks to the database with the learner's session **and** an
  HMAC signature (`SQL_GRADER_SECRET`, also stored write-only in `private.server_secrets`). Without it,
  `get_sql_challenge_key` and `record_sql_attempt` refuse, so learners can't read expected results or
  record a fake pass. Recording is idempotent per request id and applies lesson completion
  (`completion_type = 'challenge'`: all required challenges passed) in the same transaction.
- **Deploying content**: `ADMIN_EMAIL=… ADMIN_PASSWORD=… node --env-file=.env.local scripts/push-sql-content.mjs`
  pushes datasets/challenges (and sets the grading secret from `SQL_GRADER_SECRET`) through the API as
  an admin; or run `supabase/seed_sql.sql` in the SQL Editor (then set the secret, see below).
- **Dialect**: SQLite. Dates are `YYYY-MM-DD` text; SQL Server uses `TOP` instead of `LIMIT`; some
  function names differ (e.g. `strftime` vs `to_char`). Lessons call out differences where relevant.

## Architecture

```
src/
  app/                    Routes only (thin). Data comes from src/server/*
    (auth)/login|register|forgot-password|reset-password   Auth pages
    onboarding/[step]       Learner onboarding (welcome, goal, experience, tools, time)
    auth/confirm            Email-link landing (PKCE code or token_hash)
    paths/, paths/[slug]    Public catalogue + path overview with enrolment
    learn/                  Public learning hub
    (learner)/…             Signed-in area: dashboard, learn/[path]/[course]/[module]/[lesson],
                            practice, projects, profile, achievements, certificates
    admin/…                 Admin area (role checked server-side in the layout and every action)
  components/
    ui/                     Thin React wrappers around the design-system classes
    layout/                 Header, footer, theme toggle, menus
    curriculum/ auth/ profile/ admin/   Feature components
  server/                 Server-only application logic ("services"), one folder per domain
    auth/                   Session/viewer, destination logic, guards, sign-in/up/out + password reset actions
    onboarding/             Onboarding options, answers, resume state and step actions
    curriculum/             Paths, courses, modules, lessons, projects (reads, RLS-filtered)
    progress/               Enrolment, progress, lock computation, complete-lesson action
    assessment/             Quizzes/exercises (metadata in Phase 1; grading later)
    xp/ achievements/       XP summary & history, achievements, certificates
    profile/ admin/         Profile editing; admin content status & settings
  lib/                    Framework-agnostic helpers: env, routes, Supabase clients,
                          lesson content schema (zod) and syntax highlighting
  types/                  database.ts (Supabase types) and domain.ts (app types)
  proxy.ts                Session refresh + redirect of signed-out users (Next 16 "proxy")
supabase/
  migrations/             Schema, functions, RLS, storage buckets
  seed.sql                Demo Data Analyst curriculum (temporary, replaceable via CMS)
  tests/                  Supabase stubs + RLS/progress test suite for plain Postgres
design/                   Design system (the visual source of truth)
public/prototype/         The original static prototype (quiz + SQL Lab), still served
```

### Design system

`design/tokens.css` and `design/components.css` are imported into `src/app/globals.css`
unchanged. Tailwind's colour/font names are mapped onto the design tokens (`bg-surface`,
`text-muted`, `bg-accent`…), so utilities can't introduce new colours, and dark mode works
everywhere. Components use the design classes directly (`btn`, `card`, `tag`, `level`,
`progress`, `callout`, `code`, `stat`, `topic-card`, `data-topic`).

### Data model (summary)

- **Curriculum:** `learning_paths` → `courses` → `modules` → `lessons` (+ `lesson_resources`),
  each with `status` (draft/published/archived), `sort_order`, `published_at`, `created_by`,
  timestamps. Prerequisites: `course_prerequisites`, `module_prerequisites`.
- **Lesson content:** `lessons.content` is a JSON array of typed blocks (heading, paragraph,
  list, callout, code, table, key_terms, video), validated by `src/lib/content/blocks.ts`.
  The future CMS edits this JSON, so nothing is hard-coded in components.
- **Assessment:** `quizzes`, `quiz_questions`, `quiz_question_keys` (answers, admin-only),
  `quiz_attempts`, `exercises`, `exercise_solutions` (admin-only), `projects`,
  `project_submissions`.
- **Learner state:** `enrolments`, `lesson_progress`, `course_progress`, `xp_transactions`,
  `user_streaks`, `achievements`/`user_achievements`, `certificates`.
- **People:** `profiles` (1:1 with `auth.users`, created by trigger; first/last name, onboarding status),
  `roles`, `user_roles`. Roles are never stored on profiles, so profile edits can't change them.
- **Onboarding:** `learner_preferences` (goal, experience level, weekly target), `learner_tools`, and the option
  tables `learning_goals`, `experience_levels`, `tools`, `weekly_learning_targets` (add rows to add options).
  `complete_onboarding()` marks onboarding complete and enrols the learner in the path named by
  `platform_settings.default_learning_path` (Data Analyst), exactly once.
- **Settings:** `platform_settings` (`enforce_prerequisites`).

### Security model

- RLS is enabled on every table. Learners read only their own state; anonymous visitors see
  only published curriculum; admins (`public.is_admin()`) manage everything.
- Learners **cannot write** progress, XP, streaks, achievements or certificates directly.
  Those change only via `start_lesson()` / `complete_lesson()` (SECURITY DEFINER), which check
  enrolment, publication and prerequisite locks, award XP once per lesson, update the streak
  (in the learner's time zone), recalculate course/path progress and award achievements.
- Profiles: column privileges let learners edit only `display_name`, `username`, `bio`,
  `timezone`. Roles can only be granted by admins.
- Project submissions: a trigger stops learners setting feedback/score or approving themselves.
- Storage: private `learning-resources` (admin upload, signed-in read) and
  `project-submissions` (each user only under `<user id>/…`).
- Admin routes check the role on the server (layout + every server action) and RLS
  enforces it again in the database. `?next=` redirects are restricted to same-site paths.
- Admins have no direct write access to learner state (progress, enrolments, attempts, submissions,
  roles); those change only through audited, reason-required functions (see Phase 10).

## Practical projects (Phase 7)

Two manually reviewed projects, each the practical requirement of its course and attached to a
**project lesson** (`completion_type = 'project'`): **Mzansi Retail Sales Analysis** (Excel, `.xlsx`)
and **Ubuntu Logistics Operations Dashboard** (Power BI, `.pbix` + optional PDF/PNG/JPG).

- **Content is data**: brief (content blocks), objectives, requirements (by section, linked to rubric
  criteria), deliverables (allowed extensions, size limit, file count), rubric (points, optional
  minimum), pass mark, submission limit, insight-summary rules, data dictionary and an admin-only
  reviewer guide all live in the database (`supabase/seed_projects.sql` + generated
  `seed_project_data.sql`). Project type is configuration; nothing in the app branches on it.
- **Datasets**: `npm run content:projects` deterministically generates the synthetic `.xlsx`
  (3 224 rows with documented data-quality issues, written by a dependency-free xlsx writer) and the
  three CSVs, plus the reviewer guides. They are ordinary lesson resources in the private
  `learning-resources` bucket, downloaded through the access-checked `/downloads/:id` route.
  Deploy them with `ADMIN_EMAIL=… ADMIN_PASSWORD=… node --env-file=.env.local scripts/push-project-content.mjs`.
- **Workflow** (every step a SECURITY DEFINER function; learners have no direct write access):
  `start_project_draft` → `request_project_upload` (validates type/size/count, registers a
  server-generated path `{learner}/{project}/{submission}/{uuid}.{ext}`) → browser uploads straight
  to Storage with a one-time signed upload URL (progress shown) → server checks the file signature
  (magic bytes) → `confirm_project_upload` (HMAC-signed by the server, checks the stored size) →
  `save_project_draft` (autosave) → `submit_project` (idempotent, numbered, locks the version).
  Reviewers (admins, via `can_review_projects()`): `start_project_review` → `submit_project_review`
  (all criteria scored, score calculated, pass mark enforced, optimistic concurrency, completes the
  lesson in the same transaction on a pass).
- **Pages**: `/projects` (grouped by the central state in `src/lib/projects/state.ts`),
  `/projects/[projectSlug]` (brief, data, rules, rubric, workspace, history, feedback, reflection),
  project card on the lesson page, `/downloads/submissions/:fileId` (owner or reviewer, forced
  download), and the minimal review UI at `/admin/reviews`.
- **Limits**: `.xlsx` 20 MB, `.pbix` 50 MB, PDF 20 MB, images 10 MB (×5). 50 MB is the Supabase Free
  plan's per-file maximum; larger PBIX files need a paid plan and a raised global + bucket limit.
  Uploaded files are **not malware-scanned** (`scan_status = 'not_scanned'`) and are always served as
  downloads.

## Data Analyst capstone (Phase 8)

**Mzansi Commerce Performance Analysis** is the final requirement of the Data Analyst path. It is an
ordinary project on the Phase 7 engine (no separate capstone platform), attached to the required
project lesson of the Capstone course. The course requires all four earlier courses, which include
both practical projects, so the capstone stays locked (server-side) until they are complete.

- **Generic additions** (any project can use them): an estimated-hours range, a dataset version
  (copied onto each draft), a declaration learners must accept (stored with the submission),
  a recommendations field, a `.sql` plain-text file type (checked as UTF-8 text, never executed;
  reviewers see an escaped preview), and **critical requirements**: conditions the reviewer must
  confirm or a pass is refused, whatever the score. A learner can hold at most one passed
  submission per project.
- **Data** (`npm run content:projects`, deterministic, synthetic, version
  `mzansi-commerce-capstone-v1`): `sales.csv` (15 036 rows), `customers.csv` (3 200), `products.csv`
  (40), `branches.csv` (14), `returns.csv` (1 015) and the same raw data as `mzansi-commerce-v1.sqlite`
  for SQL work. Designed patterns and the intentional data-quality issues are documented only in the
  admin reviewer guide. Downloads use the existing access-checked `/downloads/:id` route.
- **Deliverables**: `.xlsx` preparation workbook (20 MB), `.sql` analysis (1 MB), `.pbix` report (50 MB),
  optional PDF/screenshots; 5–8 findings (400+ characters) and 3–5 recommendations (150+) in the platform.
- **Rubric** (100 points, pass 70%): Data preparation 15, SQL analysis 20, Data model & DAX 20,
  Data visualisation 15, Business analysis 20, Overall quality 10, plus five critical requirements.
- **Completion**: passing completes the lesson and the Capstone course in the review transaction;
  the existing `recalculate_course_progress` then marks the enrolment `completed` (once, with a
  timestamp) when every published course is complete. The dashboard shows a completed-path state.

## XP, achievements & certificates (Phase 9)

Rewards **consume** trusted learning results; they never decide them. Everything is awarded in the
database (`supabase/migrations/20261201130118_rewards_certificates.sql`); learners can only read
their own records.

- **Events (outbox).** `reward_events` holds one row per learner, event type and reference
  (`lesson_completed`, `quiz_passed`, `sql_challenge_passed`, `module_completed`, `course_completed`,
  `project_passed`, `capstone_passed`, `path_completed`), derived only from authoritative records:
  manually completed lessons, the first passing attempt of a required quiz, the first trusted SQL
  pass, modules whose required lessons are all complete, `course_progress`, reviewed project passes and
  completed enrolments. The unique key makes duplicates impossible. Triggers on those tables call
  `rewards_sync()`; each event is processed in its own subtransaction and a failure marks it `failed`
  for retry without touching the completion. `sync_my_rewards()` (called by the dashboard when events
  are pending, and by the achievements and certificates pages) retries a learner's own events.
- **XP.** Amounts come from `xp_rules` (lesson 20, required quiz 50, SQL challenge 50, module 150,
  course 300, practical project 500, capstone 1,000; path completion 0), optionally scoped to a path or
  course. `xp_transactions` is the ledger (one award per event via a unique `reward_event_id`, with rule,
  activity type and award time); totals are sums. Corrections are new `adjustment` transactions through
  `admin_adjust_xp(user, amount, reason[, reverses])` (admins only, reason required, each transaction
  reversible once). Achievements award no XP and levels award nothing, so there are no reward loops.
- **Levels.** `xp_levels`: 1 Explorer 0, 2 Learner 250, 3 Discoverer 600, 4 Problem Solver 1,000,
  5 Builder 1,500, 6 Practitioner 2,200, 7 Analyst 3,000, 8 Specialist 4,000, 9 Advanced Practitioner
  5,500, 10 Master Builder 7,500. `src/lib/rewards/levels.ts` computes progress (never NaN, negative or
  above 100%). Titles are motivational, not qualifications.
- **Streaks & weekly activity.** A qualifying completion (lesson, passed quiz, SQL challenge or project)
  adds its calendar day to `learning_days` in the platform reward time zone (`platform_settings.reward_timezone`,
  default Africa/Johannesburg; timestamps stay UTC). `streak_state()` derives the current streak (alive
  until the end of the day after the last active day), the longest streak and the last date. Viewing,
  signing in or downloading never counts. The dashboard's weekly target shows the learner's preferred
  hours separately from recorded activity (active days and completed activities); hours are never claimed.
- **Achievements.** Data-driven criteria (`event_count` with optional project/course/path slug,
  `streak_days`, `active_days_in_week`), never code: First Steps, Knowledge Seeker, Query Explorer,
  Module Finisher, Course Finisher, Excel Analyst, SQL Practitioner, Dashboard Builder, Data Analyst
  Graduate, Consistent Learner (3 active days in a week) and Consistency Builder (7-day streak).
  `user_achievements` is unique per learner and records the qualifying event.
- **Notifications.** `reward_notifications` (XP, achievement, level, course/path completion,
  certificate) are shown once at the top of learner pages and marked seen; backfilled events create none.
- **Certificates.** When a path with a `certificate_code` (Data Analyst: `DA`) completes,
  `issue_path_certificate` re-checks eligibility server-side (completed enrolment **and** every
  published course complete, which includes quizzes, challenges, both projects and the capstone) and
  issues one active certificate: `TCC-DA-<year>-<10 random hex>`, a 128-bit random verification code,
  and snapshots of the holder name, path title and completion date. Corrections use
  `reissue_certificate` (original kept as `superseded` with the reason and actor); `revoke_certificate`
  needs a reason (kept private). PDFs are generated on request from the stored snapshot by
  `/certificates/:id/download` (owner only via RLS, active certificates only), byte-identical on every
  download; nothing is stored in Storage. `/verify/:code` is public, not indexed, rate limited, and
  shows only status, holder name, path, dates, number and issuer; unknown codes get a neutral answer.
- **Backfill.** `20261201130128_rewards_backfill.sql` runs `rewards_sync(user, true)` for every learner:
  historical events keep their completion times, award XP dated then, and create no notifications.
  It is safe to run again.

## Admin dashboard & curriculum CMS (Phase 10)

Everything lives under `/admin`. The layout requires **admin or reviewer**; every page except the
review queue sits in `src/app/admin/(manage)/`, whose layout requires **admin**. Every server action
re-checks the role (`adminAction` / `reviewerAction` in `src/server/admin/guard.ts`) and the database
enforces it again (RLS and SECURITY DEFINER functions that call `is_admin()` / `can_review_projects()`).
Schema: `20261201205129_admin_cms.sql`, `20261201205311_admin_operations.sql`, `20261202054153_admin_delete_fix.sql`.

- **Roles.** `admin`: everything. `reviewer`: the review queue and review workspace only (submissions,
  files, scores, review guides and the submitter's name; no email, no other admin pages).
  `admin_set_user_role` grants/removes admin or reviewer with a reason; you can't remove your own admin
  role or the last admin.
- **Dashboard** (`/admin`): real counts (learners, active in 7 days, enrolments, completions,
  certificates), an attention queue (submissions waiting, oldest wait, failed reward events,
  curriculum problems, draft content) and recent audit entries.
- **Curriculum CMS.** Paths → courses → modules → lessons with create/edit, ordering (up/down,
  `admin_reorder`), course and module prerequisites (database refuses self, cross-path and cyclic
  prerequisites), draft/published/archived status, and a slug-change warning for published items.
  Publishing runs `entity_publish_problems()` in a trigger, so an incomplete item (no content, a quiz
  without active questions or keys, a challenge without a tested solution, a project without rubric or
  deliverables, a published child under a draft parent…) can't be published even through the API.
  Items that are published or have learner history can't be deleted (archive them instead).
  `/admin/health` lists every curriculum problem (`curriculum_issues()`).
- **Lesson content.** A block editor (heading, paragraph, list, callout, code, table, key terms,
  example, image, video, link, SQL practice, resources) validated with the same `contentBlock` schema the learner renderer uses; **Preview** renders
  the draft with the real learner components. Resources: uploads to the private `learning-resources`
  bucket (50 MB, allowed MIME list, file signature checked on the server before the record is created;
  mismatches are deleted) or https links.
- **Assessments.** Settings, single/multiple-choice, true/false and short-answer questions with keys
  stored in the protected `assessment_question_keys` table (never sent to learners), activation, ordering
  and a learner-style preview.
- **SQL challenges.** Details, dataset version, starter code, hints (a hint equal to the model answer
  is refused) and the protected validation: the model query is run in the same sandbox as the grader,
  its result previewed, and an optional sample learner answer graded before saving. Datasets
  (`/admin/datasets`) are read-only: schema, version and which challenges use them; a dataset version in
  use can't be changed (`protect_dataset_version`).
- **Projects & capstone.** Brief, requirements (critical flag), resources, deliverables (file types,
  size), rubric (weights must total 100 before publishing), review guide, pass mark and resubmission rules.
- **Reviews** (`/admin/reviews`): queue filtered by status/project with paging and wait times; the
  workspace (Phase 7/8) shows full version history; every status change is audited.
- **Learners.** Search and paging; a learner record with enrolments, course and lesson progress,
  attempts, submissions, XP ledger, achievements and certificates. Corrections need a reason and show
  their impact: `admin_correct_lesson_progress` (complete a manual lesson / reset a lesson),
  `admin_set_enrolment` (active/withdrawn), XP adjustment, achievement award/revoke.
- **Rewards.** XP rules (amounts, scope, active), levels (`admin_save_levels`, thresholds validated as a
  set), achievements (supported criteria only).
- **Certificates.** Search by number, name or status; revoke (reason) and reissue (corrected name);
  admins can download any certificate PDF.
- **Audit log** (`/admin/audit`): `admin_audit_log` records actor, action, entity, reason, and old/new
  values for every admin change (row triggers on 24 tables plus explicit entries). It is append-only:
  a trigger refuses update, delete and truncate for everyone, including the database owner.
- **Reports & exports.** `/admin/reports` (`admin_report()`): learners (staff excluded), activity,
  completion, assessment pass rates, SQL, projects, certificates. CSV exports (enrolments, progress,
  assessments, submissions, certificates) at `/admin/exports/:kind`, admin-only, formula-injection-safe,
  each download audited.
- **Settings.** Prerequisite enforcement, reward time zone, certificate issuer name and
  support email. No secrets are stored or shown.
- **Forms.** Field-level errors that keep what was typed, unsaved-changes warnings, confirmation
  dialogs that state the consequence, and optimistic concurrency (a save is refused if someone else
  changed the item since the form was opened).

## Production hardening (Phase 11)

Security, operations and release tooling ahead of production. Details live in `docs/production/`:

| Document | What it covers |
|---|---|
| `security.md` | Every security control and where it is enforced (rate limits, CSP/HSTS, admin gating, SQL sandbox layers, files, secrets) |
| `release-gate.md` | `npm run test:release`: TypeScript, lint, unit tests, database suite, API gate and application gate (staging) |
| `environments.md` | Development / staging / production, environment variables, seeds, building a database from migrations |
| `backup-and-recovery.md` | What to back up, `scripts/backup-storage.mjs`, restore procedure and tests |
| `monitoring-and-logging.md` | Structured logs, `onRequestError`, alert webhook, `/api/health` |
| `operations-runbook.md` | Roles, first admin, review workflow, learner support, incidents, rollback, curriculum publishing |
| `privacy-and-data.md` | Learner data inventory, certificate verification exposure, deletion design, privacy requests, cookies (POPIA preparation, not legal advice) |
| `curriculum-launch-matrix.md` | Content readiness per course and the content-production checklist |
| `phase-12-prerequisites.md` | Everything needed for production deployment |

Phase 11 database changes: `20261202132221_production_hardening.sql` (shared signed rate
limiter, admin-only validators, idempotent XP adjustments, legal/support/environment settings,
learner data export), `20261202165955_rate_limit_peek.sql`, `20261202174534_trigger_function_grants.sql`.

## What exists today

**Built:** full auth lifecycle (register, email confirmation, sign in/out, forgotten/reset password,
expired-session handling); five-step resumable onboarding with Data Analyst enrolment; public
catalogue and path pages; enrolment; path/course/module/lesson pages with progress, locks,
prev/next navigation and "mark as complete" (XP, streaks, achievements); dashboard; profile
editing; achievements and certificates pages; practical projects with uploads, submissions and manual review (Phase 7); the Data Analyst capstone and path completion (Phase 8); XP, levels, streaks, badges, Data Analyst certificates with PDF download and public verification (Phase 9); the admin dashboard,
curriculum CMS, assessment/SQL/project management, review queue, learner administration, reward and
certificate administration, audit log, reports and CSV exports (Phase 10); light/dark theme.

**Not planned yet:** payments, community features.

The static **prototype** (topic quizzes and an in-browser SQL Lab) is still served at
`/prototype/…` and linked from **/practice** until those tools are rebuilt in the platform.
