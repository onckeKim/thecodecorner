-- =============================================================================
-- The Code Corner — Phase 6: SQL playground & challenge engine
--
-- Learner SQL NEVER runs in this database. It runs in sql.js (SQLite/WebAssembly) on
-- disposable in-memory copies of synthetic training datasets: in the learner's browser
-- for practice, and in an isolated worker on the app server for grading. This database
-- only stores dataset metadata, challenge definitions, protected expected results and
-- learner attempts.
--
-- Extends the Phase 1 structure:
--   exercises           + slug, dataset link, category, required flag, attempt limit, solution reveal
--   exercise_solutions  + protected expected result and comparison settings (admin-only, as before)
--   new: sql_datasets, exercise_hints, exercise_hint_reveals, exercise_attempts
--   new: private.server_secrets + signed functions, so grading results can only be
--        recorded by the app server (a learner calling the API directly can't forge a pass).
-- =============================================================================

-- 1. Server secret (not exposed through the API) ----------------------------------------------
create schema if not exists private;
revoke all on schema private from public;
create table private.server_secrets (
  name       text primary key,
  value      text not null check (length(value) >= 32),
  created_at timestamptz not null default now()
);
alter table private.server_secrets enable row level security;  -- no policies: definer functions only
comment on table private.server_secrets is
  'Secrets shared with the app server (e.g. sql_grader). Set out of band, never in migrations or seeds.';

create or replace function private.verify_server_signature(p_payload text, p_signature text, p_issued_at bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_secret text;
begin
  select value into v_secret from private.server_secrets where name = 'sql_grader';
  if v_secret is null then
    raise exception 'SQL grading is not configured' using errcode = '55000';
  end if;
  if p_issued_at is null or abs(extract(epoch from now()) - p_issued_at) > 120 then
    raise exception 'Request expired' using errcode = '42501';
  end if;
  if p_signature is null
     or encode(extensions.hmac(p_payload, v_secret, 'sha256'), 'hex') <> lower(p_signature) then
    raise exception 'Invalid request signature' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function private.verify_server_signature(text, text, bigint) from public;

-- 2. Datasets ---------------------------------------------------------------------------------------
create table public.sql_datasets (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  version      integer not null check (version > 0),
  name         text not null,
  description  text,
  dialect      text not null default 'sqlite' check (dialect in ('sqlite')),
  source_type  text not null default 'bundled' check (source_type in ('bundled')),
  asset_path   text not null check (asset_path ~ '^/datasets/[a-z0-9-]+\.sql$'),
  checksum     text not null check (checksum ~ '^[0-9a-f]{64}$'),
  schema       jsonb not null default '{}'::jsonb check (jsonb_typeof(schema) = 'object'),
  is_synthetic boolean not null default true check (is_synthetic),
  sort_order   integer not null default 0,
  status       public.content_status not null default 'draft',
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (slug, version)
);
comment on column public.sql_datasets.checksum is 'SHA-256 of the dataset SQL. Grading refuses to run if the bundled dataset differs (version mismatch).';
create trigger set_updated_at before update on public.sql_datasets for each row execute function public.set_updated_at();
create trigger set_published_at before insert or update of status on public.sql_datasets for each row execute function public.set_published_at();
alter table public.sql_datasets enable row level security;
create policy "signed-in users read published datasets" on public.sql_datasets
  for select to authenticated using (status = 'published' or (select public.is_admin()));
create policy "admins insert sql_datasets" on public.sql_datasets for insert to authenticated with check ((select public.is_admin()));
create policy "admins update sql_datasets" on public.sql_datasets for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admins delete sql_datasets" on public.sql_datasets for delete to authenticated using ((select public.is_admin()));

-- 3. Challenges (exercises) ------------------------------------------------------------------------
alter table public.exercises
  add column slug text check (slug is null or slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  add column dataset_id uuid references public.sql_datasets (id) on delete restrict,
  add column category text check (category is null or category in (
    'select_columns', 'filter_rows', 'sort_results', 'remove_duplicates', 'aggregate', 'group_results',
    'filter_groups', 'classify_rows', 'join_tables', 'null_handling', 'subqueries')),
  add column required_for_completion boolean not null default true,
  add column max_attempts integer check (max_attempts is null or max_attempts > 0),
  add column solution_reveal text not null default 'never' check (solution_reveal in ('never', 'after_pass'));
create unique index exercises_lesson_slug_key on public.exercises (lesson_id, slug);
create index exercises_dataset_idx on public.exercises (dataset_id);
comment on column public.exercises.dataset is 'Deprecated Phase 1 placeholder; SQL challenges use dataset_id.';

alter table public.exercise_solutions
  add column expected_columns jsonb check (expected_columns is null or jsonb_typeof(expected_columns) = 'array'),
  add column expected_rows jsonb check (expected_rows is null or jsonb_typeof(expected_rows) = 'array'),
  add column dataset_checksum text,
  add column order_matters boolean not null default false,
  add column column_match text not null default 'names' check (column_match in ('names', 'position')),
  add column allow_extra_columns boolean not null default false,
  add column numeric_tolerance numeric(12,6) not null default 0.005 check (numeric_tolerance between 0 and 1),
  add column case_sensitive boolean not null default true,
  add column ignore_duplicates boolean not null default false,
  add column explanation text;
comment on table public.exercise_solutions is
  'Protected (admin-only): model solution, expected result and comparison settings. Never returned to learners before allowed.';

create table public.exercise_hints (
  id          uuid primary key default gen_random_uuid(),
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  hint_text   text not null check (length(hint_text) between 1 and 1000),
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index exercise_hints_exercise_idx on public.exercise_hints (exercise_id, sort_order);
create trigger set_updated_at before update on public.exercise_hints for each row execute function public.set_updated_at();
alter table public.exercise_hints enable row level security;
create policy "signed-in users read hints of readable exercises" on public.exercise_hints
  for select to authenticated using (exists (select 1 from public.exercises e where e.id = exercise_id));
create policy "admins insert exercise_hints" on public.exercise_hints for insert to authenticated with check ((select public.is_admin()));
create policy "admins update exercise_hints" on public.exercise_hints for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admins delete exercise_hints" on public.exercise_hints for delete to authenticated using ((select public.is_admin()));

-- Hint usage (for future analysis; never affects pass/fail).
create table public.exercise_hint_reveals (
  user_id     uuid not null references auth.users (id) on delete cascade,
  hint_id     uuid not null references public.exercise_hints (id) on delete cascade,
  revealed_at timestamptz not null default now(),
  primary key (user_id, hint_id)
);
create index exercise_hint_reveals_hint_idx on public.exercise_hint_reveals (hint_id);
alter table public.exercise_hint_reveals enable row level security;
create policy "learners read own hint reveals" on public.exercise_hint_reveals
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "learners record own hint reveals" on public.exercise_hint_reveals
  for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.exercise_hints h where h.id = hint_id));

-- 4. Attempts ------------------------------------------------------------------------------------------
create table public.exercise_attempts (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  exercise_id      uuid not null references public.exercises (id) on delete restrict,
  attempt_number   integer not null check (attempt_number > 0),
  request_id       uuid not null unique,
  submitted_sql    text not null check (length(submitted_sql) <= 5000),
  execution_status text not null check (execution_status in ('success', 'error', 'rejected')),
  passed           boolean not null,
  feedback_code    text not null check (length(feedback_code) <= 40),
  result_meta      jsonb not null default '{}'::jsonb check (jsonb_typeof(result_meta) = 'object'),
  duration_ms      integer check (duration_ms is null or duration_ms >= 0),
  dataset_version  integer,
  created_at       timestamptz not null default now(),
  unique (user_id, exercise_id, attempt_number),
  check (not passed or execution_status = 'success')
);
create index exercise_attempts_exercise_idx on public.exercise_attempts (exercise_id);
create index exercise_attempts_user_recent_idx on public.exercise_attempts (user_id, created_at desc);
comment on table public.exercise_attempts is
  'Graded SQL challenge submissions. Written only through record_sql_attempt() (signed by the app server). Kept for learner history; submitted SQL is learner content.';
alter table public.exercise_attempts enable row level security;
create policy "learners read own sql attempts" on public.exercise_attempts
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));

-- 5. Validation ---------------------------------------------------------------------------------------------
create or replace function public.exercise_problems(p_exercise_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  with x as (
    select e.*, d.status as dataset_status, d.checksum as dataset_checksum_live,
           s.exercise_id is not null as has_key, s.solution, s.expected_columns, s.expected_rows, s.dataset_checksum
    from public.exercises e
    left join public.sql_datasets d on d.id = e.dataset_id
    left join public.exercise_solutions s on s.exercise_id = e.id
    where e.id = p_exercise_id
  )
  select coalesce(array_agg(problem), '{}') from (
    select 'Challenge not found' as problem where not exists (select 1 from x)
    union all select 'Only SQL challenges can be graded' from x where exercise_type <> 'sql'
    union all select 'Challenge must belong to a lesson' from x where lesson_id is null
    union all select 'Challenge needs a slug' from x where slug is null
    union all select 'Dataset is missing' from x where dataset_id is null
    union all select 'Dataset is not published' from x where dataset_id is not null and dataset_status is distinct from 'published'
    union all select 'Instructions are missing' from x where jsonb_array_length(instructions) = 0
    union all select 'Validation definition is missing' from x where not has_key or solution is null or length(btrim(solution)) = 0
    union all select 'Expected columns are missing' from x where has_key and (expected_columns is null or jsonb_array_length(expected_columns) = 0)
    union all select 'Expected rows are missing' from x where has_key and expected_rows is null
    union all select 'Expected result was generated from a different dataset version' from x
      where has_key and dataset_checksum is distinct from dataset_checksum_live
  ) p;
$$;
revoke execute on function public.exercise_problems(uuid) from public, anon;
grant execute on function public.exercise_problems(uuid) to authenticated;

create or replace function public.assert_exercise_publishable()
returns trigger
language plpgsql
set search_path = ''
as $$
declare v_problems text[];
begin
  if new.status = 'published' and new.exercise_type = 'sql'
     and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    v_problems := public.exercise_problems(new.id);
    if cardinality(v_problems) > 0 then
      raise exception 'Challenge cannot be published: %', array_to_string(v_problems, '; ') using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
create trigger assert_publishable before insert or update of status on public.exercises
  for each row execute function public.assert_exercise_publishable();

-- 6. Completion ---------------------------------------------------------------------------------------------
-- A lesson completed by challenges is satisfied when every required published SQL challenge
-- on it has a passing attempt (or, if none is required, any of them has).
create or replace function public.lesson_challenges_satisfied(p_user_id uuid, p_lesson_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with c as (
    select e.id, e.required_for_completion,
           exists (select 1 from public.exercise_attempts a where a.exercise_id = e.id and a.user_id = p_user_id and a.passed) as passed
    from public.exercises e
    where e.lesson_id = p_lesson_id and e.status = 'published' and e.exercise_type = 'sql'
  )
  select case
    when exists (select 1 from c where required_for_completion) then not exists (select 1 from c where required_for_completion and not passed)
    else exists (select 1 from c where passed)
  end;
$$;
revoke execute on function public.lesson_challenges_satisfied(uuid, uuid) from public, anon, authenticated;

-- Shared checks for the challenge functions (raises learner-facing errors).
create or replace function public.assert_can_attempt_challenge(p_user_id uuid, p_exercise_id uuid)
returns public.exercises
language plpgsql
security definer
set search_path = ''
as $$
declare v_e public.exercises;
begin
  if p_user_id is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v_e from public.exercises where id = p_exercise_id;
  if not found or v_e.exercise_type <> 'sql' or (v_e.status <> 'published' and not public.is_admin()) then
    raise exception 'Challenge not found' using errcode = 'P0002';
  end if;
  perform 1 from public.assert_can_study_lesson(p_user_id, v_e.lesson_id);  -- enrolment, visibility, locks
  if cardinality(public.exercise_problems(p_exercise_id)) > 0 then
    raise exception 'This challenge isn''t available yet' using errcode = '42501';
  end if;
  return v_e;
end;
$$;
revoke execute on function public.assert_can_attempt_challenge(uuid, uuid) from public, anon, authenticated;

-- 7. Server-signed grading API ------------------------------------------------------------------------------------
-- Returns the protected validation definition to the app server (signature required).
create or replace function public.get_sql_challenge_key(p_exercise_id uuid, p_issued_at bigint, p_signature text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user   uuid := auth.uid();
  v_e      public.exercises;
  v_d      public.sql_datasets;
  v_s      public.exercise_solutions;
  v_used   integer;
  v_recent integer;
begin
  perform private.verify_server_signature(format('key|%s|%s|%s', p_exercise_id, v_user, p_issued_at), p_signature, p_issued_at);
  v_e := public.assert_can_attempt_challenge(v_user, p_exercise_id);

  select count(*) into v_used from public.exercise_attempts where user_id = v_user and exercise_id = p_exercise_id;
  if v_e.max_attempts is not null and v_used >= v_e.max_attempts then
    raise exception 'You have used all % attempts for this challenge', v_e.max_attempts using errcode = '42501';
  end if;
  select count(*) into v_recent from public.exercise_attempts where user_id = v_user and created_at > now() - interval '1 minute';
  if v_recent >= 10 then
    raise exception 'Too many submissions. Wait a minute, then submit again' using errcode = '42501';
  end if;

  select * into v_d from public.sql_datasets where id = v_e.dataset_id;
  select * into v_s from public.exercise_solutions where exercise_id = p_exercise_id;
  return jsonb_build_object(
    'dataset_slug', v_d.slug, 'dataset_version', v_d.version, 'dataset_checksum', v_d.checksum,
    'expected_columns', v_s.expected_columns, 'expected_rows', v_s.expected_rows,
    'order_matters', v_s.order_matters, 'column_match', v_s.column_match,
    'allow_extra_columns', v_s.allow_extra_columns, 'numeric_tolerance', v_s.numeric_tolerance,
    'case_sensitive', v_s.case_sensitive, 'ignore_duplicates', v_s.ignore_duplicates);
end;
$$;

-- Records a graded attempt (signature required) and applies lesson completion. Idempotent per request id.
create or replace function public.record_sql_attempt(
  p_exercise_id uuid, p_request_id uuid, p_sql text, p_status text, p_passed boolean,
  p_feedback_code text, p_meta text, p_duration_ms integer, p_issued_at bigint, p_signature text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user     uuid := auth.uid();
  v_e        public.exercises;
  v_existing public.exercise_attempts;
  v_attempt  public.exercise_attempts;
  v_lesson   public.lessons;
  v_course   uuid;
begin
  perform private.verify_server_signature(
    format('attempt|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s',
      p_exercise_id, v_user, p_request_id, p_issued_at, case when p_passed then 1 else 0 end, p_status,
      p_feedback_code, coalesce(p_duration_ms, -1),
      encode(extensions.digest(p_sql, 'sha256'), 'hex'), encode(extensions.digest(p_meta, 'sha256'), 'hex')),
    p_signature, p_issued_at);

  select * into v_existing from public.exercise_attempts where request_id = p_request_id;
  if found then
    if v_existing.user_id <> v_user then raise exception 'Invalid request' using errcode = '42501'; end if;
    v_attempt := v_existing;
  else
    v_e := public.assert_can_attempt_challenge(v_user, p_exercise_id);
    perform pg_advisory_xact_lock(hashtextextended('sql:' || v_user::text || ':' || p_exercise_id::text, 0));
    if v_e.max_attempts is not null
       and (select count(*) from public.exercise_attempts where user_id = v_user and exercise_id = p_exercise_id) >= v_e.max_attempts then
      raise exception 'You have used all % attempts for this challenge', v_e.max_attempts using errcode = '42501';
    end if;
    if (select count(*) from public.exercise_attempts where user_id = v_user and created_at > now() - interval '1 minute') >= 10 then
      raise exception 'Too many submissions. Wait a minute, then submit again' using errcode = '42501';
    end if;
    insert into public.exercise_attempts
      (user_id, exercise_id, attempt_number, request_id, submitted_sql, execution_status, passed, feedback_code, result_meta, duration_ms, dataset_version)
    values (v_user, p_exercise_id,
            coalesce((select max(attempt_number) from public.exercise_attempts where user_id = v_user and exercise_id = p_exercise_id), 0) + 1,
            p_request_id, p_sql, p_status, p_passed, p_feedback_code, p_meta::jsonb, p_duration_ms,
            (select version from public.sql_datasets where id = v_e.dataset_id))
    returning * into v_attempt;

    -- Completion for challenge-completed lessons (same transaction).
    select * into v_lesson from public.lessons where id = v_e.lesson_id;
    if p_passed and v_lesson.completion_type = 'challenge'
       and public.lesson_challenges_satisfied(v_user, v_lesson.id) then
      insert into public.lesson_progress as lp (user_id, lesson_id, status, completed_at)
      values (v_user, v_lesson.id, 'completed', now())
      on conflict (user_id, lesson_id) do update set
        status = 'completed', completed_at = coalesce(lp.completed_at, now()), last_viewed_at = now();
      select course_id into v_course from public.modules where id = v_lesson.module_id;
      perform public.recalculate_course_progress(v_user, v_course);
    end if;
  end if;

  select * into v_lesson from public.lessons where id = (select lesson_id from public.exercises where id = v_attempt.exercise_id);
  return jsonb_build_object(
    'attempt_id', v_attempt.id, 'attempt_number', v_attempt.attempt_number, 'passed', v_attempt.passed,
    'already_recorded', v_existing.id is not null,
    'challenge_passed', exists (select 1 from public.exercise_attempts where user_id = v_user and exercise_id = v_attempt.exercise_id and passed),
    'lesson_completed', exists (select 1 from public.lesson_progress where user_id = v_user and lesson_id = v_lesson.id and status = 'completed'));
end;
$$;

-- The model solution, only when the challenge allows it and the learner has passed.
create or replace function public.get_sql_challenge_solution(p_exercise_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_e public.exercises;
begin
  v_e := public.assert_can_attempt_challenge(v_user, p_exercise_id);
  if v_e.solution_reveal <> 'after_pass'
     or not exists (select 1 from public.exercise_attempts where user_id = v_user and exercise_id = p_exercise_id and passed) then
    raise exception 'The model solution isn''t available yet' using errcode = '42501';
  end if;
  return (select solution from public.exercise_solutions where exercise_id = p_exercise_id);
end;
$$;

revoke execute on function public.get_sql_challenge_key(uuid, bigint, text) from public, anon;
revoke execute on function public.record_sql_attempt(uuid, uuid, text, text, boolean, text, text, integer, bigint, text) from public, anon;
revoke execute on function public.get_sql_challenge_solution(uuid) from public, anon;
grant execute on function public.get_sql_challenge_key(uuid, bigint, text) to authenticated;
grant execute on function public.record_sql_attempt(uuid, uuid, text, text, boolean, text, text, integer, bigint, text) to authenticated;
grant execute on function public.get_sql_challenge_solution(uuid) to authenticated;
