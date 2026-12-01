-- =============================================================================
-- The Code Corner — Phase 9: XP, levels, streaks, achievements and certificates
--
-- Rewards CONSUME trusted learning results; they never decide them.
--
--   reward_events      one row per (learner, event type, reference): lesson_completed,
--                      quiz_passed, sql_challenge_passed, module_completed, course_completed,
--                      project_passed, capstone_passed, path_completed. Derived only from
--                      authoritative records (lesson_progress, assessment_attempts,
--                      exercise_attempts, project_submissions, course_progress, enrolments),
--                      so the same completion can never produce two events.
--   rewards_sync()     derives missing events and processes pending/failed ones:
--                        XP (from configurable xp_rules, one transaction per event),
--                        learning days (streaks), achievements (data-driven criteria),
--                        Data Analyst certificate issuance, in-platform notifications.
--                      Each event is processed in its own subtransaction; a failure marks the
--                      event 'failed' for a later retry and never undoes the completion.
--   Triggers on the authoritative tables call rewards_sync() (errors are contained), and
--   learners can call sync_my_rewards() to retry their own pending events.
--
-- XP is a ledger (xp_transactions): totals are sums of transactions; corrections are new
-- adjustment transactions (admin_adjust_xp). Learners cannot write any reward table.
-- =============================================================================

-- 0. Configuration ---------------------------------------------------------------------------------
insert into public.platform_settings (key, value, description) values
  ('reward_timezone', '"Africa/Johannesburg"'::jsonb,
   'Time zone used to turn qualifying activity into calendar days for streaks and weekly activity.')
on conflict (key) do nothing;

create or replace function public.reward_timezone(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  -- Platform-wide for now; a learner-specific zone can be returned here later.
  select coalesce((select value #>> '{}' from public.platform_settings where key = 'reward_timezone'), 'Africa/Johannesburg');
$$;

alter table public.learning_paths add column certificate_code text check (certificate_code is null or certificate_code ~ '^[A-Z]{2,6}$');
comment on column public.learning_paths.certificate_code is 'If set, completing the path issues a certificate numbered TCC-<code>-<year>-<random>.';
update public.learning_paths set certificate_code = 'DA' where slug = 'data-analyst';

alter table public.projects add column kind text not null default 'practical' check (kind in ('practical', 'capstone'));
update public.projects set kind = 'capstone' where slug = 'mzansi-commerce-capstone';

-- 1. XP rules and levels -----------------------------------------------------------------------------
create table public.xp_rules (
  id            uuid primary key default gen_random_uuid(),
  activity_type text not null check (activity_type in ('lesson_completed', 'quiz_passed', 'sql_challenge_passed', 'module_completed',
                                                        'course_completed', 'project_passed', 'capstone_passed', 'path_completed')),
  xp_amount     integer not null check (xp_amount between 0 and 100000),
  enabled       boolean not null default true,
  description   text not null,
  path_id       uuid references public.learning_paths (id) on delete cascade,
  course_id     uuid references public.courses (id) on delete cascade,
  version       integer not null default 1 check (version > 0),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique nulls not distinct (activity_type, path_id, course_id)
);
create index xp_rules_path_idx on public.xp_rules (path_id);
create index xp_rules_course_idx on public.xp_rules (course_id);
create trigger set_updated_at before update on public.xp_rules for each row execute function public.set_updated_at();
insert into public.xp_rules (activity_type, xp_amount, description) values
  ('lesson_completed', 20, 'Complete a reading lesson'),
  ('quiz_passed', 50, 'Pass a required quiz (first pass only)'),
  ('sql_challenge_passed', 50, 'Pass a SQL challenge (first pass only)'),
  ('module_completed', 150, 'Complete a module'),
  ('course_completed', 300, 'Complete a course'),
  ('project_passed', 500, 'Pass a practical project'),
  ('capstone_passed', 1000, 'Pass a capstone'),
  ('path_completed', 0, 'Complete a learning path (recognised by the certificate, no extra XP)');

create table public.xp_levels (
  level      integer primary key check (level > 0),
  title      text not null,
  min_xp     integer not null unique check (min_xp >= 0),
  created_at timestamptz not null default now()
);
insert into public.xp_levels (level, title, min_xp) values
  (1, 'Explorer', 0), (2, 'Learner', 250), (3, 'Discoverer', 600), (4, 'Problem Solver', 1000), (5, 'Builder', 1500),
  (6, 'Practitioner', 2200), (7, 'Analyst', 3000), (8, 'Specialist', 4000), (9, 'Advanced Practitioner', 5500), (10, 'Master Builder', 7500);
comment on table public.xp_levels is 'Platform gamification levels. Titles are motivational, not professional qualifications.';

create or replace function public.level_for_xp(p_xp integer)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select level from public.xp_levels where min_xp <= greatest(coalesce(p_xp, 0), 0) order by min_xp desc limit 1), 1);
$$;

-- 2. Reward events (the outbox) -------------------------------------------------------------------------
create table public.reward_events (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  event_type   text not null check (event_type in ('lesson_completed', 'quiz_passed', 'sql_challenge_passed', 'module_completed',
                                                     'course_completed', 'project_passed', 'capstone_passed', 'path_completed')),
  reference_id uuid not null,
  occurred_at  timestamptz not null,
  is_backfill  boolean not null default false,
  status       text not null default 'pending' check (status in ('pending', 'processed', 'failed')),
  attempts     integer not null default 0,
  last_error   text,
  xp_awarded   integer not null default 0,
  processed_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (user_id, event_type, reference_id)
);
create index reward_events_user_status_idx on public.reward_events (user_id, status, occurred_at);
comment on table public.reward_events is 'Completion events for rewards, derived from authoritative records. One per learner, type and reference.';

-- 3. XP ledger -------------------------------------------------------------------------------------------
alter type public.xp_source add value if not exists 'module';
alter type public.xp_source add value if not exists 'course';
alter type public.xp_source add value if not exists 'path';
alter table public.xp_transactions
  add column reward_event_id uuid unique references public.reward_events (id) on delete set null,
  add column rule_id uuid references public.xp_rules (id) on delete set null,
  add column activity_type text,
  add column transaction_type text not null default 'award' check (transaction_type in ('award', 'adjustment')),
  add column reason text check (reason is null or char_length(reason) <= 500),
  add column reverses_transaction_id uuid references public.xp_transactions (id) on delete set null,
  add column awarded_at timestamptz not null default now(),
  add constraint xp_adjustment_has_reason check (transaction_type <> 'adjustment' or (reason is not null and created_by is not null));
create index xp_transactions_rule_idx on public.xp_transactions (rule_id);
create index xp_transactions_reverses_idx on public.xp_transactions (reverses_transaction_id);
-- One award per event replaces the Phase 1 "once per source" rule.
drop index public.xp_transactions_once_per_source_idx;

-- 4. Learning days (streaks) ----------------------------------------------------------------------------
create table public.learning_days (
  user_id        uuid not null references auth.users (id) on delete cascade,
  activity_date  date not null,
  first_event_id uuid references public.reward_events (id) on delete set null,
  first_at       timestamptz not null,
  primary key (user_id, activity_date)
);
create index learning_days_event_idx on public.learning_days (first_event_id);
comment on table public.learning_days is 'Calendar days (reward time zone) with at least one qualifying completion. Streaks are derived from these.';

-- 5. Achievements -----------------------------------------------------------------------------------------
alter table public.achievements drop constraint if exists achievements_criteria_check;
alter table public.achievements
  add column category text not null default 'Learning' check (category in ('Learning', 'Assessments', 'SQL', 'Projects', 'Consistency', 'Milestones')),
  add column badge_reference text;
-- Phase 1 placeholder achievements: those that match the new catalogue are redefined below;
-- the others (counts of lessons, a 3-day streak, an XP total) are archived. None were awarded.
update public.achievements set status = 'archived', criteria = '{"type":"event_count","event":"lesson_completed","threshold":5}'::jsonb where slug = 'five-lessons';
update public.achievements set status = 'archived', criteria = '{"type":"streak_days","threshold":3}'::jsonb where slug = 'streak-3';
update public.achievements set status = 'archived', criteria = '{"type":"event_count","event":"lesson_completed","threshold":10}'::jsonb where slug = 'xp-250';
insert into public.achievements (slug, title, description, icon, xp_reward, criteria, category, badge_reference, sort_order, status) values
  ('first-lesson', 'First Steps', 'Complete your first lesson.', '🚀', 0, '{"type":"event_count","event":"lesson_completed","threshold":1}', 'Learning', 'first-steps', 1, 'published'),
  ('knowledge-seeker', 'Knowledge Seeker', 'Pass your first quiz.', '🧠', 0, '{"type":"event_count","event":"quiz_passed","threshold":1}', 'Assessments', 'knowledge-seeker', 2, 'published'),
  ('query-explorer', 'Query Explorer', 'Pass your first SQL challenge.', '🔍', 0, '{"type":"event_count","event":"sql_challenge_passed","threshold":1}', 'SQL', 'query-explorer', 3, 'published'),
  ('module-finisher', 'Module Finisher', 'Complete your first module.', '📦', 0, '{"type":"event_count","event":"module_completed","threshold":1}', 'Learning', 'module-finisher', 4, 'published'),
  ('first-course', 'Course Finisher', 'Complete your first course.', '🏁', 0, '{"type":"event_count","event":"course_completed","threshold":1}', 'Milestones', 'course-finisher', 5, 'published'),
  ('excel-analyst', 'Excel Analyst', 'Pass the Mzansi Retail Sales Analysis Excel project.', '📊', 0, '{"type":"event_count","event":"project_passed","project":"mzansi-retail-sales-analysis","threshold":1}', 'Projects', 'excel-analyst', 6, 'published'),
  ('sql-practitioner', 'SQL Practitioner', 'Complete the SQL for Data Analysis course.', '🗄️', 0, '{"type":"event_count","event":"course_completed","course":"sql-for-data-analysis","threshold":1}', 'SQL', 'sql-practitioner', 7, 'published'),
  ('dashboard-builder', 'Dashboard Builder', 'Pass the Ubuntu Logistics Power BI project.', '📈', 0, '{"type":"event_count","event":"project_passed","project":"ubuntu-logistics-operations-dashboard","threshold":1}', 'Projects', 'dashboard-builder', 8, 'published'),
  ('data-analyst-graduate', 'Data Analyst Graduate', 'Pass the capstone and complete the Data Analyst path.', '🎓', 0, '{"type":"event_count","event":"path_completed","path":"data-analyst","threshold":1}', 'Milestones', 'data-analyst-graduate', 9, 'published'),
  ('consistent-learner', 'Consistent Learner', 'Complete learning activities on three different days in one week.', '📅', 0, '{"type":"active_days_in_week","threshold":3}', 'Consistency', 'consistent-learner', 10, 'published'),
  ('streak-7', 'Consistency Builder', 'Reach a seven-day learning streak.', '⚡', 0, '{"type":"streak_days","threshold":7}', 'Consistency', 'consistency-builder', 11, 'published')
on conflict (slug) do update set title = excluded.title, description = excluded.description, icon = excluded.icon, xp_reward = 0,
  criteria = excluded.criteria, category = excluded.category, badge_reference = excluded.badge_reference, sort_order = excluded.sort_order, status = excluded.status;
update public.achievements set xp_reward = 0;  -- achievements recognise; they don't award XP (no reward loops)
alter table public.achievements
  add constraint achievements_criteria_shape check (
    jsonb_typeof(criteria) = 'object' and criteria ->> 'type' in ('event_count', 'streak_days', 'active_days_in_week')
    and (criteria -> 'threshold') is not null and jsonb_typeof(criteria -> 'threshold') = 'number');
comment on column public.achievements.criteria is
  'Structured criteria (never code): {"type":"event_count","event":"quiz_passed","threshold":1[,"project"|"course"|"path":"slug"]}, {"type":"streak_days","threshold":7}, {"type":"active_days_in_week","threshold":3}.';
alter table public.user_achievements add column qualifying_event_id uuid references public.reward_events (id) on delete set null;
create index user_achievements_event_idx on public.user_achievements (qualifying_event_id);

-- 6. Notifications ------------------------------------------------------------------------------------------
create table public.reward_notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('xp', 'achievement', 'level_up', 'certificate', 'course_completed', 'path_completed')),
  title      text not null,
  body       text,
  event_id   uuid references public.reward_events (id) on delete set null,
  created_at timestamptz not null default now(),
  seen_at    timestamptz
);
create index reward_notifications_user_idx on public.reward_notifications (user_id, seen_at, created_at desc);
create index reward_notifications_event_idx on public.reward_notifications (event_id);
create unique index reward_notifications_once on public.reward_notifications (user_id, kind, event_id) where event_id is not null;

-- 7. Certificates -------------------------------------------------------------------------------------------
alter table public.certificates
  add column status text not null default 'active' check (status in ('active', 'revoked', 'superseded')),
  add column completed_at timestamptz,
  add column holder_name text,
  add column path_title text,
  add column template_version integer not null default 1,
  add column issue_event_id uuid references public.reward_events (id) on delete set null,
  add column revoked_at timestamptz,
  add column revoked_by uuid references auth.users (id) on delete set null,
  add column revocation_reason text check (revocation_reason is null or char_length(revocation_reason) <= 1000),
  add column replaces_certificate_id uuid references public.certificates (id) on delete set null,
  add column correction_reason text check (correction_reason is null or char_length(correction_reason) <= 1000),
  add column corrected_by uuid references auth.users (id) on delete set null,
  add column updated_at timestamptz not null default now(),
  add constraint certificates_revocation check (status <> 'revoked' or (revoked_at is not null and revocation_reason is not null));
alter table public.certificates drop constraint certificates_user_id_path_id_key;
alter table public.certificates drop constraint certificates_user_id_course_id_key;
create unique index certificates_one_active_path on public.certificates (user_id, path_id) where status = 'active' and path_id is not null;
create unique index certificates_one_active_course on public.certificates (user_id, course_id) where status = 'active' and course_id is not null;
create index certificates_user_idx on public.certificates (user_id);
create index certificates_issue_event_idx on public.certificates (issue_event_id);
create index certificates_revoked_by_idx on public.certificates (revoked_by);
create index certificates_replaces_idx on public.certificates (replaces_certificate_id);
create index certificates_corrected_by_idx on public.certificates (corrected_by);
create trigger set_updated_at before update on public.certificates for each row execute function public.set_updated_at();
comment on column public.certificates.verification_code is 'Public, unguessable verification identifier (128-bit random).';

-- 8. RLS ------------------------------------------------------------------------------------------------------
-- Reward records are written only by the trusted functions below (no direct writes, admins included).
drop policy if exists "admins adjust xp" on public.xp_transactions;
drop policy if exists "admins insert user_achievements" on public.user_achievements;
drop policy if exists "admins update user_achievements" on public.user_achievements;
drop policy if exists "admins delete user_achievements" on public.user_achievements;
drop policy if exists "admins insert user_streaks" on public.user_streaks;
drop policy if exists "admins update user_streaks" on public.user_streaks;
drop policy if exists "admins delete user_streaks" on public.user_streaks;
drop policy if exists "admins insert certificates" on public.certificates;
drop policy if exists "admins update certificates" on public.certificates;
drop policy if exists "admins delete certificates" on public.certificates;

alter table public.xp_rules enable row level security;
alter table public.xp_levels enable row level security;
alter table public.reward_events enable row level security;
alter table public.learning_days enable row level security;
alter table public.reward_notifications enable row level security;
create policy "signed-in users read xp rules" on public.xp_rules for select to authenticated using (true);
create policy "admins insert xp_rules" on public.xp_rules for insert to authenticated with check ((select public.is_admin()));
create policy "admins update xp_rules" on public.xp_rules for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admins delete xp_rules" on public.xp_rules for delete to authenticated using ((select public.is_admin()));
create policy "signed-in users read levels" on public.xp_levels for select to authenticated using (true);
create policy "admins insert xp_levels" on public.xp_levels for insert to authenticated with check ((select public.is_admin()));
create policy "admins update xp_levels" on public.xp_levels for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admins delete xp_levels" on public.xp_levels for delete to authenticated using ((select public.is_admin()));
create policy "users read own reward events; admins read all" on public.reward_events
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "users read own learning days; admins read all" on public.learning_days
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "users read own notifications" on public.reward_notifications
  for select to authenticated using (user_id = (select auth.uid()));

-- 9. Event derivation and processing --------------------------------------------------------------------------
-- Course / path an event belongs to (for scoped XP rules and messages).
create or replace function public.reward_event_scope(p_type text, p_ref uuid, out o_course uuid, out o_path uuid, out o_title text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_type = 'lesson_completed' then
    select c.id, c.path_id, l.title into o_course, o_path, o_title from public.lessons l join public.modules m on m.id = l.module_id join public.courses c on c.id = m.course_id where l.id = p_ref;
  elsif p_type = 'quiz_passed' then
    select coalesce(c.id, c2.id), coalesce(c.path_id, c2.path_id), a.title into o_course, o_path, o_title
    from public.assessments a
    left join public.lessons l on l.id = a.lesson_id left join public.modules m on m.id = l.module_id left join public.courses c on c.id = m.course_id
    left join public.courses c2 on c2.id = a.course_id
    where a.id = p_ref;
  elsif p_type = 'sql_challenge_passed' then
    select c.id, c.path_id, e.title into o_course, o_path, o_title from public.exercises e join public.lessons l on l.id = e.lesson_id join public.modules m on m.id = l.module_id join public.courses c on c.id = m.course_id where e.id = p_ref;
  elsif p_type = 'module_completed' then
    select c.id, c.path_id, m.title into o_course, o_path, o_title from public.modules m join public.courses c on c.id = m.course_id where m.id = p_ref;
  elsif p_type = 'course_completed' then
    select c.id, c.path_id, c.title into o_course, o_path, o_title from public.courses c where c.id = p_ref;
  elsif p_type in ('project_passed', 'capstone_passed') then
    select p.course_id, p.path_id, p.title into o_course, o_path, o_title from public.projects p where p.id = p_ref;
  elsif p_type = 'path_completed' then
    select null, p.id, p.title into o_course, o_path, o_title from public.learning_paths p where p.id = p_ref;
  end if;
end;
$$;

-- Records missing events from authoritative completion records (idempotent).
create or replace function public.derive_reward_events(p_user_id uuid, p_backfill boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.reward_events (user_id, event_type, reference_id, occurred_at, is_backfill)
  -- reading (manually completed) lessons
  select p_user_id, 'lesson_completed', lp.lesson_id, lp.completed_at, p_backfill
  from public.lesson_progress lp join public.lessons l on l.id = lp.lesson_id
  where lp.user_id = p_user_id and lp.status = 'completed' and lp.completed_at is not null and l.completion_type = 'manual'
  union all
  -- first pass of each required quiz
  select p_user_id, 'quiz_passed', a.assessment_id, min(a.submitted_at), p_backfill
  from public.assessment_attempts a join public.assessments s on s.id = a.assessment_id
  where a.user_id = p_user_id and a.status = 'submitted' and a.passed and a.submitted_at is not null and s.required_for_completion
  group by a.assessment_id
  union all
  -- first trusted pass of each SQL challenge
  select p_user_id, 'sql_challenge_passed', x.exercise_id, min(x.created_at), p_backfill
  from public.exercise_attempts x where x.user_id = p_user_id and x.passed
  group by x.exercise_id
  union all
  -- modules whose required published lessons are all complete
  select p_user_id, 'module_completed', m.id, max(lp.completed_at), p_backfill
  from public.modules m
  join public.lessons l on l.module_id = m.id and l.status = 'published' and l.is_required
  left join public.lesson_progress lp on lp.lesson_id = l.id and lp.user_id = p_user_id and lp.status = 'completed'
  where m.status = 'published'
  group by m.id
  having count(*) > 0 and count(lp.lesson_id) = count(*)
  union all
  select p_user_id, 'course_completed', cp.course_id, cp.completed_at, p_backfill
  from public.course_progress cp where cp.user_id = p_user_id and cp.status = 'completed' and cp.completed_at is not null
  union all
  select p_user_id, case when p.kind = 'capstone' then 'capstone_passed' else 'project_passed' end, s.project_id, coalesce(s.reviewed_at, s.updated_at), p_backfill
  from public.project_submissions s join public.projects p on p.id = s.project_id
  where s.user_id = p_user_id and s.status = 'passed'
  union all
  select p_user_id, 'path_completed', e.path_id, e.completed_at, p_backfill
  from public.enrolments e where e.user_id = p_user_id and e.status = 'completed' and e.completed_at is not null
  on conflict (user_id, event_type, reference_id) do nothing;
$$;

-- Server-side certificate eligibility: the enrolment is completed and every published course of
-- the path is complete (which includes required assessments, challenges, projects and capstone).
create or replace function public.path_certificate_eligible(p_user_id uuid, p_path_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.enrolments e where e.user_id = p_user_id and e.path_id = p_path_id and e.status = 'completed')
     and exists (select 1 from public.courses c where c.path_id = p_path_id and c.status = 'published')
     and not exists (select 1 from public.courses c where c.path_id = p_path_id and c.status = 'published'
                     and not public.is_course_completed(p_user_id, c.id));
$$;

-- Issues the path certificate once (idempotent: one active certificate per learner and path).
create or replace function public.issue_path_certificate(p_user_id uuid, p_path_id uuid, p_event_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path   public.learning_paths;
  v_cert   uuid;
  v_name   text;
  v_done   timestamptz;
  v_number text;
begin
  select * into v_path from public.learning_paths where id = p_path_id;
  if v_path.certificate_code is null then return null; end if;
  select id into v_cert from public.certificates where user_id = p_user_id and path_id = p_path_id and status = 'active';
  if found then return v_cert; end if;
  if not public.path_certificate_eligible(p_user_id, p_path_id) then return null; end if;

  select coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), nullif(btrim(p.display_name), ''), 'Learner')
    into v_name from public.profiles p where p.id = p_user_id;
  select completed_at into v_done from public.enrolments where user_id = p_user_id and path_id = p_path_id;
  loop
    v_number := format('TCC-%s-%s-%s', v_path.certificate_code, to_char(now() at time zone 'UTC', 'YYYY'),
                       upper(substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 10)));
    exit when not exists (select 1 from public.certificates where certificate_number = v_number);
  end loop;
  insert into public.certificates (user_id, path_id, certificate_number, verification_code, issued_at, completed_at, holder_name, path_title, issue_event_id)
  values (p_user_id, p_path_id, v_number, encode(extensions.gen_random_bytes(16), 'hex'), now(), v_done, coalesce(v_name, 'Learner'), v_path.title, p_event_id)
  on conflict do nothing
  returning id into v_cert;
  return v_cert;
end;
$$;

-- Earliest day on which the learner's streak reached p_days (null if never).
create or replace function public.streak_reached_on(p_user_id uuid, p_days integer)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  with d as (
    select activity_date, activity_date - (row_number() over (order by activity_date))::int as grp
    from public.learning_days where user_id = p_user_id
  ), runs as (
    select activity_date, row_number() over (partition by grp order by activity_date) as len from d
  )
  select min(activity_date) from runs where len >= p_days;
$$;

-- Evaluates every published achievement from trusted records (events / learning days).
create or replace function public.evaluate_reward_achievements(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a        record;
  v_crit   jsonb;
  v_ref    uuid;
  v_event  public.reward_events;
  v_day    date;
  v_at     timestamptz;
  v_ok     boolean;
  v_rows   integer;
begin
  for a in select * from public.achievements where status = 'published'
           and not exists (select 1 from public.user_achievements ua where ua.user_id = p_user_id and ua.achievement_id = achievements.id)
  loop
    v_crit := a.criteria; v_ok := false; v_event := null; v_at := null;
    if v_crit ->> 'type' = 'event_count' then
      v_ref := null;
      if v_crit ? 'project' then select id into v_ref from public.projects where slug = v_crit ->> 'project' order by created_at limit 1;
      elsif v_crit ? 'course' then select id into v_ref from public.courses where slug = v_crit ->> 'course' order by created_at limit 1;
      elsif v_crit ? 'path' then select id into v_ref from public.learning_paths where slug = v_crit ->> 'path';
      end if;
      if (v_crit ? 'project' or v_crit ? 'course' or v_crit ? 'path') and v_ref is null then continue; end if;
      select * into v_event from public.reward_events e
      where e.user_id = p_user_id and e.event_type = v_crit ->> 'event' and (v_ref is null or e.reference_id = v_ref)
      order by e.occurred_at, e.created_at offset greatest((v_crit ->> 'threshold')::int, 1) - 1 limit 1;
      v_ok := v_event.id is not null; v_at := v_event.occurred_at;
    elsif v_crit ->> 'type' = 'streak_days' then
      v_day := public.streak_reached_on(p_user_id, (v_crit ->> 'threshold')::int);
      if v_day is not null then
        select ld.first_at, ld.first_event_id into v_at, v_ref from public.learning_days ld where ld.user_id = p_user_id and ld.activity_date = v_day;
        select * into v_event from public.reward_events where id = v_ref;
        v_ok := true;
      end if;
    elsif v_crit ->> 'type' = 'active_days_in_week' then
      select ld.first_at, ld.first_event_id into v_at, v_ref from (
        select ld.*, row_number() over (partition by date_trunc('week', ld.activity_date) order by ld.activity_date) as n
        from public.learning_days ld where ld.user_id = p_user_id) ld
      where ld.n = (v_crit ->> 'threshold')::int order by ld.activity_date limit 1;
      if v_at is not null then
        v_ok := true;
        select * into v_event from public.reward_events where id = v_ref;
      end if;
    end if;
    continue when not v_ok;

    insert into public.user_achievements (user_id, achievement_id, awarded_at, qualifying_event_id)
    values (p_user_id, a.id, coalesce(v_at, now()), v_event.id)
    on conflict do nothing;
    get diagnostics v_rows = row_count;
    if v_rows > 0 and coalesce(v_event.is_backfill, false) is false then
      insert into public.reward_notifications (user_id, kind, title, body)
      values (p_user_id, 'achievement', 'Achievement unlocked: ' || a.title, a.description);
    end if;
  end loop;
end;
$$;

-- Derives events and processes everything pending for one learner. Safe to call repeatedly.
create or replace function public.rewards_sync(p_user_id uuid, p_backfill boolean default false)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  e          public.reward_events;
  v_rule     public.xp_rules;
  v_scope    record;
  v_source   public.xp_source;
  v_before   integer;
  v_after    integer;
  v_xp       integer;
  v_tz       text := public.reward_timezone(p_user_id);
  v_day      date;
  v_cert     uuid;
  v_count    integer := 0;
  v_longest  integer;
begin
  if p_user_id is null then return 0; end if;
  perform pg_advisory_xact_lock(hashtextextended('rewards:' || p_user_id::text, 0));
  perform public.derive_reward_events(p_user_id, p_backfill);

  for e in select * from public.reward_events where user_id = p_user_id and status <> 'processed' and attempts < 10 order by occurred_at, created_at loop
    begin
      select * into v_scope from public.reward_event_scope(e.event_type, e.reference_id);
      select * into v_rule from public.xp_rules r
      where r.activity_type = e.event_type and r.enabled
        and (r.course_id is null or r.course_id = v_scope.o_course) and (r.path_id is null or r.path_id = v_scope.o_path)
      order by (r.course_id is not null) desc, (r.path_id is not null) desc, r.version desc limit 1;
      v_xp := 0;
      if v_rule.id is not null and v_rule.xp_amount > 0 then
        select coalesce(sum(amount), 0) into v_before from public.xp_transactions where user_id = p_user_id;
        v_source := case e.event_type
          when 'lesson_completed' then 'lesson' when 'quiz_passed' then 'quiz' when 'sql_challenge_passed' then 'exercise'
          when 'module_completed' then 'module' when 'course_completed' then 'course' when 'path_completed' then 'path'
          else 'project' end::public.xp_source;
        insert into public.xp_transactions (user_id, amount, source_type, source_id, description, reward_event_id, rule_id, activity_type, transaction_type, awarded_at)
        values (p_user_id, v_rule.xp_amount, v_source, e.reference_id, v_rule.description || coalesce(': ' || v_scope.o_title, ''), e.id, v_rule.id, e.event_type, 'award',
                case when e.is_backfill then e.occurred_at else now() end)
        on conflict (reward_event_id) do nothing;
        if found then
          v_xp := v_rule.xp_amount;
          v_after := v_before + v_xp;
          if not e.is_backfill then
            insert into public.reward_notifications (user_id, kind, title, body, event_id)
            values (p_user_id, 'xp', format('+%s XP', v_xp), v_rule.description || coalesce(': ' || v_scope.o_title, ''), e.id)
            on conflict do nothing;
            if public.level_for_xp(v_after) > public.level_for_xp(v_before) then
              insert into public.reward_notifications (user_id, kind, title, body, event_id)
              select p_user_id, 'level_up', format('Level %s reached: %s', l.level, l.title), 'Levels track your activity on The Code Corner.', e.id
              from public.xp_levels l where l.level = public.level_for_xp(v_after)
              on conflict do nothing;
            end if;
          end if;
        end if;
      end if;

      -- Qualifying learning activity → a learning day (streaks, weekly activity).
      if e.event_type in ('lesson_completed', 'quiz_passed', 'sql_challenge_passed', 'project_passed', 'capstone_passed') then
        v_day := (e.occurred_at at time zone v_tz)::date;
        insert into public.learning_days (user_id, activity_date, first_event_id, first_at) values (p_user_id, v_day, e.id, e.occurred_at)
        on conflict (user_id, activity_date) do update
          set first_event_id = case when excluded.first_at < learning_days.first_at then excluded.first_event_id else learning_days.first_event_id end,
              first_at = least(learning_days.first_at, excluded.first_at);
      end if;

      if not e.is_backfill and e.event_type in ('course_completed', 'path_completed') then
        insert into public.reward_notifications (user_id, kind, title, body, event_id)
        values (p_user_id, e.event_type, case when e.event_type = 'course_completed' then 'Course completed: ' else 'Learning path completed: ' end || coalesce(v_scope.o_title, ''), null, e.id)
        on conflict do nothing;
      end if;

      if e.event_type = 'path_completed' then
        v_cert := public.issue_path_certificate(p_user_id, e.reference_id, e.id);
        if v_cert is not null and not e.is_backfill then
          insert into public.reward_notifications (user_id, kind, title, body, event_id)
          values (p_user_id, 'certificate', 'Your certificate is ready', 'Download it from Certificates. Its verification page shows your name and certificate details to anyone with the link.', e.id)
          on conflict do nothing;
        end if;
      end if;

      update public.reward_events set status = 'processed', processed_at = now(), xp_awarded = v_xp, last_error = null, attempts = attempts + 1 where id = e.id;
      v_count := v_count + 1;
    exception when others then
      update public.reward_events set status = 'failed', attempts = attempts + 1, last_error = left(sqlerrm, 500) where id = e.id;
    end;
  end loop;

  -- Streak summary (current streak is evaluated against "today" when read).
  select coalesce(max(len), 0) into v_longest from (
    select count(*) as len from (select activity_date, activity_date - (row_number() over (order by activity_date))::int g
                                 from public.learning_days where user_id = p_user_id) d group by g) runs;
  insert into public.user_streaks as s (user_id, current_streak, longest_streak, last_activity_date, updated_at)
  select p_user_id, st.current_streak, greatest(st.longest_streak, v_longest), st.last_activity_date, now()
  from public.streak_state(p_user_id) st
  on conflict (user_id) do update set current_streak = excluded.current_streak, longest_streak = excluded.longest_streak,
    last_activity_date = excluded.last_activity_date, updated_at = now();

  begin
    perform public.evaluate_reward_achievements(p_user_id);
  exception when others then
    raise warning 'achievement evaluation failed for %: %', p_user_id, sqlerrm;
  end;
  return v_count;
end;
$$;

-- Current streak / longest streak / last day, evaluated now in the reward time zone.
create or replace function public.streak_state(p_user_id uuid, p_at timestamptz default now())
returns table (current_streak integer, longest_streak integer, last_activity_date date, today date)
language sql
stable
security definer
set search_path = ''
as $$
  with t as (select (p_at at time zone public.reward_timezone(p_user_id))::date as today),
  d as (select activity_date, activity_date - (row_number() over (order by activity_date))::int as g
        from public.learning_days where user_id = p_user_id and activity_date <= (select today from t)),
  runs as (select g, count(*)::int as len, max(activity_date) as last_day from d group by g)
  select
    coalesce((select len from runs where last_day >= (select today from t) - 1 order by last_day desc limit 1), 0),
    coalesce((select max(len) from runs), 0),
    (select max(last_day) from runs),
    (select today from t);
$$;

-- 10. Triggers on authoritative records ---------------------------------------------------------------------
create or replace function public.rewards_after_completion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_fire boolean := false;
begin
  if tg_table_name = 'lesson_progress' then
    v_fire := new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed');
  elsif tg_table_name = 'assessment_attempts' then
    v_fire := new.passed is true and new.status = 'submitted' and (tg_op = 'INSERT' or old.passed is distinct from true or old.status is distinct from 'submitted');
  elsif tg_table_name = 'exercise_attempts' then
    v_fire := new.passed is true;
  elsif tg_table_name = 'project_submissions' then
    v_fire := new.status = 'passed' and (tg_op = 'INSERT' or old.status is distinct from 'passed');
  elsif tg_table_name = 'course_progress' then
    v_fire := new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed');
  elsif tg_table_name = 'enrolments' then
    v_fire := new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed');
  end if;
  if v_fire then
    begin
      perform public.rewards_sync(new.user_id, false);
    exception when others then
      -- Never block the learning result; the events stay pending and can be retried.
      raise warning 'rewards_sync failed for %: %', new.user_id, sqlerrm;
    end;
  end if;
  return null;
end;
$$;
create trigger rewards_after_completion after insert or update on public.lesson_progress for each row execute function public.rewards_after_completion();
create trigger rewards_after_completion after insert or update on public.assessment_attempts for each row execute function public.rewards_after_completion();
create trigger rewards_after_completion after insert on public.exercise_attempts for each row execute function public.rewards_after_completion();
create trigger rewards_after_completion after insert or update on public.project_submissions for each row execute function public.rewards_after_completion();
create trigger rewards_after_completion after insert or update on public.course_progress for each row execute function public.rewards_after_completion();
create trigger rewards_after_completion after insert or update on public.enrolments for each row execute function public.rewards_after_completion();

-- 11. Learner-facing functions -------------------------------------------------------------------------------
-- Retries the caller's own pending rewards (derived from their trusted records only).
create or replace function public.sync_my_rewards()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  return public.rewards_sync(auth.uid(), false);
end;
$$;

create or replace function public.get_reward_summary()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with s as (select * from public.streak_state(auth.uid()))
  select jsonb_build_object(
    'total_xp', coalesce((select sum(amount) from public.xp_transactions where user_id = auth.uid()), 0),
    'current_streak', (select current_streak from s),
    'longest_streak', (select longest_streak from s),
    'last_activity_date', (select last_activity_date from s),
    'today', (select today from s),
    'timezone', public.reward_timezone(auth.uid()),
    'week_days', coalesce((select jsonb_agg(activity_date order by activity_date) from public.learning_days
                           where user_id = auth.uid() and activity_date >= date_trunc('week', (select today from s))::date and activity_date <= (select today from s)), '[]'::jsonb),
    'achievements_earned', (select count(*) from public.user_achievements ua join public.achievements a on a.id = ua.achievement_id
                            where ua.user_id = auth.uid() and a.status = 'published'),
    'pending_events', (select count(*) from public.reward_events where user_id = auth.uid() and status <> 'processed'))
  where auth.uid() is not null;
$$;

create or replace function public.mark_reward_notifications_seen(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v integer;
begin
  update public.reward_notifications set seen_at = now()
   where user_id = auth.uid() and seen_at is null and id = any (coalesce(p_ids, '{}'));
  get diagnostics v = row_count;
  return v;
end;
$$;

-- Keep the Phase 1 summary function consistent with the ledger and the new streaks.
create or replace function public.get_learning_summary()
returns table (total_xp integer, lessons_completed integer, courses_completed integer, current_streak integer, longest_streak integer, achievements_earned integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((select sum(amount) from public.xp_transactions where user_id = auth.uid()), 0)::integer,
    (select count(*) from public.lesson_progress where user_id = auth.uid() and status = 'completed')::integer,
    (select count(*) from public.course_progress where user_id = auth.uid() and status = 'completed')::integer,
    (select s.current_streak from public.streak_state(auth.uid()) s),
    (select s.longest_streak from public.streak_state(auth.uid()) s),
    (select count(*) from public.user_achievements ua join public.achievements a on a.id = ua.achievement_id where ua.user_id = auth.uid() and a.status = 'published')::integer
  where auth.uid() is not null;
$$;

-- Public certificate verification: only the approved fields, by unguessable code.
create or replace function public.verify_certificate(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'status', c.status, 'holder_name', c.holder_name, 'path_title', c.path_title,
    'completed_at', c.completed_at, 'issued_at', c.issued_at, 'certificate_number', c.certificate_number,
    'revoked_at', c.revoked_at, 'issuer', 'The Code Corner')
  from public.certificates c
  where p_code ~ '^[0-9a-f]{32}$' and c.verification_code = p_code;
$$;

-- 12. Administrative operations (trusted; Phase 10 adds the interface) -------------------------------------------
create or replace function public.admin_adjust_xp(p_user_id uuid, p_amount integer, p_reason text, p_reverses uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid; v_rev public.xp_transactions;
begin
  if not public.is_admin() then raise exception 'Only administrators can adjust XP' using errcode = '42501'; end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 100000 then raise exception 'Invalid amount' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'A reason is required' using errcode = '22023'; end if;
  if p_reverses is not null then
    select * into v_rev from public.xp_transactions where id = p_reverses and user_id = p_user_id;
    if not found then raise exception 'Transaction to reverse not found' using errcode = 'P0002'; end if;
    if exists (select 1 from public.xp_transactions where reverses_transaction_id = p_reverses) then
      raise exception 'That transaction has already been reversed' using errcode = '22023';
    end if;
  end if;
  insert into public.xp_transactions (user_id, amount, source_type, description, transaction_type, reason, reverses_transaction_id, created_by, activity_type)
  values (p_user_id, p_amount, 'admin_adjustment', 'Adjustment: ' || btrim(p_reason), 'adjustment', btrim(p_reason), p_reverses, auth.uid(), 'adjustment')
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.revoke_certificate(p_certificate_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Only administrators can revoke certificates' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'A reason is required' using errcode = '22023'; end if;
  update public.certificates set status = 'revoked', revoked_at = now(), revoked_by = auth.uid(), revocation_reason = btrim(p_reason)
   where id = p_certificate_id and status = 'active';
  if not found then raise exception 'No active certificate with that id' using errcode = 'P0002'; end if;
end;
$$;

-- Correction: the original stays (superseded, with the reason); a new certificate replaces it.
create or replace function public.reissue_certificate(p_certificate_id uuid, p_holder_name text, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_old public.certificates; v_new uuid; v_number text; v_code text;
begin
  if not public.is_admin() then raise exception 'Only administrators can reissue certificates' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'A reason is required' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_holder_name, ''))) not between 2 and 120 then raise exception 'Invalid name' using errcode = '22023'; end if;
  select * into v_old from public.certificates where id = p_certificate_id and status = 'active' for update;
  if not found then raise exception 'No active certificate with that id' using errcode = 'P0002'; end if;
  select code into v_code from (select certificate_code as code from public.learning_paths where id = v_old.path_id) x;
  loop
    v_number := format('TCC-%s-%s-%s', coalesce(v_code, 'XX'), to_char(now() at time zone 'UTC', 'YYYY'), upper(substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 10)));
    exit when not exists (select 1 from public.certificates where certificate_number = v_number);
  end loop;
  update public.certificates set status = 'superseded', correction_reason = btrim(p_reason), corrected_by = auth.uid() where id = v_old.id;
  insert into public.certificates (user_id, path_id, course_id, certificate_number, verification_code, issued_at, completed_at, holder_name, path_title,
                                   template_version, issue_event_id, replaces_certificate_id, correction_reason, corrected_by)
  values (v_old.user_id, v_old.path_id, v_old.course_id, v_number, encode(extensions.gen_random_bytes(16), 'hex'), now(), v_old.completed_at,
          btrim(p_holder_name), v_old.path_title, v_old.template_version, v_old.issue_event_id, v_old.id, btrim(p_reason), auth.uid())
  returning id into v_new;
  return v_new;
end;
$$;

-- 13. Grants ---------------------------------------------------------------------------------------------------
revoke execute on function public.reward_timezone(uuid) from public, anon, authenticated;
revoke execute on function public.level_for_xp(integer) from public, anon;
revoke execute on function public.reward_event_scope(text, uuid) from public, anon, authenticated;
revoke execute on function public.derive_reward_events(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.path_certificate_eligible(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.issue_path_certificate(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.streak_reached_on(uuid, integer) from public, anon, authenticated;
revoke execute on function public.evaluate_reward_achievements(uuid) from public, anon, authenticated;
revoke execute on function public.rewards_sync(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.streak_state(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.rewards_after_completion() from public, anon, authenticated;
revoke execute on function public.sync_my_rewards() from public, anon;
revoke execute on function public.get_reward_summary() from public, anon;
revoke execute on function public.mark_reward_notifications_seen(uuid[]) from public, anon;
revoke execute on function public.get_learning_summary() from public, anon;
revoke execute on function public.admin_adjust_xp(uuid, integer, text, uuid) from public, anon;
revoke execute on function public.revoke_certificate(uuid, text) from public, anon;
revoke execute on function public.reissue_certificate(uuid, text, text) from public, anon;
revoke execute on function public.verify_certificate(text) from public;
grant execute on function public.level_for_xp(integer) to authenticated;
grant execute on function public.sync_my_rewards() to authenticated;
grant execute on function public.get_reward_summary() to authenticated;
grant execute on function public.mark_reward_notifications_seen(uuid[]) to authenticated;
grant execute on function public.get_learning_summary() to authenticated;
grant execute on function public.admin_adjust_xp(uuid, integer, text, uuid) to authenticated;
grant execute on function public.revoke_certificate(uuid, text) to authenticated;
grant execute on function public.reissue_certificate(uuid, text, text) to authenticated;
grant execute on function public.verify_certificate(text) to anon, authenticated;
