# Database tests

`rls_and_progress_test.sql` checks the security and business rules of the migration with
simulated learners and an admin plus anonymous access. It runs **165 checks**,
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
  attempt limits hold, and other learners' attempts can't be read, answered or submitted.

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
