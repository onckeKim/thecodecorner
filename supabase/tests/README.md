# Database tests

`rls_and_progress_test.sql` checks the security and business rules of the migration with
simulated learners and an admin plus anonymous access. It runs **346 checks**,
including that:

- learners can't read each other's data, grant themselves XP/achievements/admin, or write
  progress directly;
- `complete_lesson()` requires enrolment and access, is idempotent and updates course progress
  (since Phase 4 it no longer awards XP, streaks or achievements);
- prerequisites lock later courses until earlier ones are complete (and admins bypass them);
- drafts are hidden, answer keys are admin-only, and storage folders are per-user;
- (Phase 2) profiles are created once, onboarding can only be completed via `complete_onboarding()`
  with every answer present, it enrols in Data Analyst exactly once, and learners can't read or edit
  each other's onboarding answers or grant themselves admin;
- (Phase 3) optional lessons don't count, empty courses don't block, enrolment recovery is
  idempotent and never re-activates a withdrawn enrolment, and locked lessons can't be completed;
- (Phase 4) lesson types and completion strategy, one progress row per learner and lesson,
  throttled last-access updates, the original `completed_at` is kept, assessment/empty lessons
  can't be completed manually, `can_access_lesson()` (incl. no probing other learners), resource
  downloads only for accessible lessons, and lessons with progress can't be hard-deleted;
- (Phase 5) invalid assessments can't be published, learners can't read answer keys or attempt
  snapshots, attempts start/resume once (refresh-safe) and are numbered per learner, saves are
  validated, scoring is weighted and server-side (66.67% fails a 70% pass mark, normalised short
  answers pass), double submission is idempotent, scores/pass state can't be set by learners,
  passing completes the assessment lesson and a later failed retake doesn't undo it, optional
  quizzes don't complete lessons, hidden feedback stays hidden, timed attempts auto-submit,
  attempt limits hold, and other learners' attempts can't be read, answered or submitted;
- (Phase 6) all 18 seeded SQL challenges pass publish validation, learners can't read expected
  results, model solutions or the grading secret, unsigned/expired/forged grading requests are
  refused (including a signature made for another learner), replays are idempotent, attempts are
  numbered, results can't be edited, every required challenge completes the lesson (optional ones
  never block it, later failures never undo it), solutions unlock only after passing, rate and
  attempt limits hold, unenrolled/locked/unpublished challenges can't be attempted, and an expected
  result built from another dataset version can't be published;
- (Phase 7) projects are attached to lessons with database-stored rubrics (100 points each) and pass
  marks; locked/unenrolled/anonymous learners can't start a project; drafts are idempotent (one per
  learner and project); learners can't insert or update submissions, files or scores directly;
  `.xlsm`, executables, extensionless and oversized files are refused and filenames can't shape the
  storage path; uploads go only to server-registered paths; confirmation needs the stored object
  **and** a server signature (forged/expired ones are refused); pending or missing files and short
  required insight summaries block submission; submission is idempotent and numbered; submitted
  versions are locked (text, files and storage objects); other learners see nothing; only reviewers
  can start/submit reviews, never on their own work; stale (optimistic-concurrency) reviews, missing,
  fractional or out-of-range scores, passes below the stored pass mark and changes-requested without
  feedback are refused; the score is calculated; changes requested keeps the lesson incomplete;
  resubmission is #2 and keeps #1 with its feedback; a pass completes the lesson and the Excel course;
  passed projects can't be reopened; reflection only after passing; submission limits count
  submissions, not drafts; and project lessons can't be completed manually;
- (Phase 8) the capstone's rubric, pass mark, dataset version, declaration and level are stored as
  data; it requires all four earlier courses (so both practical projects) and stays locked, through
  the API too, until then; reviewer guides and configuration are protected; drafts record the dataset
  version; .xlsx, .sql (plain text, max 1 MB) and .pbix are all required; findings (400+ characters),
  recommendations (150+) and the declaration are enforced and the declaration is stored; submitted,
  under-review and changes-requested capstones never complete the path; changes requested accepts
  required changes without overall feedback; a pass needs the pass mark **and** every reviewer-confirmed
  critical requirement (a 90% submission without SQL is refused; exactly 70% with all of them passes);
  checks for another project are rejected; every check is recorded per version; a pass completes the
  lesson, the capstone course (the optional overview doesn't block it) and the enrolment with a
  timestamp that later recalculations don't change; a learner can never hold two passed submissions
  and a repeated pass is refused.

- (Phase 9) XP rules, levels and achievements are configuration; a configured amount is used; repeat
  completions, revisits and repeated syncs award nothing; a failed quiz awards nothing, the first pass 50
  and a passing retake nothing; module/course XP follows real completion; ledger totals equal the
  summaries; each trusted SQL pass awards once and none exist without a recorded pass; reviewed project
  passes award 500 (not-passed nothing), the capstone 1,000 once; duplicate events are rejected;
  admin adjustments are audited, need a reason and reverse once; level thresholds (0, 249, 250, 7,500,
  above the top, negative); streaks with controlled timestamps around SAST midnight (multiple activities
  on a day, a missed day, longest kept, a full missed day resets, views don't count); Consistent Learner
  and Consistency Builder (dated on the seventh day, never twice); certificates: incomplete or forced
  completion without the courses/projects/capstone issues nothing, the graduate gets one active
  certificate with name, path, completion date and a well-formed number, repeated issuance returns the
  same one, the name is a snapshot, verification exposes only the approved fields and fails safely,
  reissue keeps the original as superseded, revocation needs a reason and the reason is never public;
  learners can't write any reward or certificate table or call the internal/admin functions; the
  backfill creates no duplicates, keeps historical times and creates no notifications.

- (Phase 10) roles: learners and reviewers can't reach admin data or functions; reviewers see and review
  submissions only; admins lost direct writes to learner state; role changes need a reason, can't remove
  your own admin role or the last admin. Curriculum integrity: self, cross-path and cyclic course/module
  prerequisites are refused; incomplete paths, courses, modules, lessons, quizzes, challenges and projects
  can't be published (including a published child under a draft parent); published items and items with
  learner history can't be deleted; a dataset version in use can't change; level thresholds are
  validated as a set. Corrections: completing a manual lesson and resetting a lesson recalculate course
  and path progress (a reset reopens a completed enrolment); enrolment changes, revoked achievements
  (excluded from summaries) and restoring them; reordering. Audit: every admin change writes an entry with
  actor, old and new values; settings changes and certificate revoke/reissue are audited; entries can't be
  updated or deleted even with direct database access; deleting a staff account keeps its XP
  adjustments and the audit trail. Reports exclude staff from learner totals.

- (Phase 11) the shared rate limiter counts per key, resets after its window, refuses forged and
  stale signatures and non-hash keys, keeps counters unreadable, and its read-only peek records
  nothing; learners can't call the quiz/challenge validators or the publish-check trigger functions,
  yet still start quizzes and admins still see publish problems; XP adjustments are idempotent per
  request id and a request id can't be reused; the learner data export is admin-only, needs a
  reason, covers every learner table, leaves out internal notes and is audited; the new settings exist.

`scripts/test-db.sh` also loads `supabase/tests/fixtures.sql` (test-only curriculum such as a
draft lesson) and `supabase/seed_sql.sql` (generated by `npm run content:sql`) and
`supabase/seed_projects.sql` + `supabase/seed_project_data.sql` (generated by `npm run content:projects`),
which include the Phase 8 capstone.

## Running

These tests need only a plain PostgreSQL 15+ server (no Docker or Supabase CLI).
`supabase_stubs.sql` provides minimal stand-ins for Supabase's `auth` and `storage` schemas
and API roles. **Never run the stubs against a real Supabase project.**

```bash
PGHOST=localhost PGPORT=5432 PGUSER=postgres npm run test:db
```

The script recreates a throwaway database (`tcc_test`, override with `TEST_DB=…`), applies
the stubs, every migration and the seed, then runs the suite. It stops at the first failing
check.
