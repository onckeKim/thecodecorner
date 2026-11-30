-- =============================================================================
-- The Code Corner — Phase 5: quiz & assessment engine
--
-- Extends the Phase 1 quiz structure (no parallel tables):
--   quizzes            -> assessments              (+ type, course link, feedback/shuffle/required settings)
--   quiz_questions     -> assessment_questions     (+ is_active; options move to their own table)
--   quiz_question_keys -> assessment_question_keys (admin-only: correct option ids, accepted answers, explanation)
--   quiz_attempts      -> assessment_attempts      (+ attempt number, status, expiry, server-calculated result)
--   new: assessment_question_options     (learner-visible options, no correctness)
--   new: assessment_attempt_questions    (per-attempt snapshot: presented question/options order,
--                                          answer key at start, learner response, scored result)
--
-- Learners never write attempt data directly. Everything goes through SECURITY DEFINER
-- functions: start_assessment_attempt, save_assessment_answer, submit_assessment_attempt,
-- get_assessment_attempt. Scoring, pass/fail and lesson completion happen in the same
-- transaction as submission.
-- =============================================================================

-- 1. Rename ---------------------------------------------------------------------------------
alter table public.quizzes rename to assessments;
alter table public.quiz_questions rename to assessment_questions;
alter table public.quiz_question_keys rename to assessment_question_keys;
alter table public.quiz_attempts rename to assessment_attempts;
alter table public.assessment_questions rename column quiz_id to assessment_id;
alter table public.assessment_attempts rename column quiz_id to assessment_id;
alter table public.assessment_attempts rename column score to points_earned;
alter table public.assessment_attempts rename column max_score to points_available;

alter index public.quizzes_lesson_idx rename to assessments_lesson_idx;
alter index public.quizzes_module_idx rename to assessments_module_idx;
alter index public.quizzes_created_by_idx rename to assessments_created_by_idx;
alter index public.quiz_questions_quiz_idx rename to assessment_questions_assessment_idx;
alter index public.quiz_attempts_user_quiz_idx rename to assessment_attempts_user_assessment_idx;
alter index public.quiz_attempts_quiz_idx rename to assessment_attempts_assessment_idx;

alter policy "signed-in users read published quizzes" on public.assessments rename to "signed-in users read published assessments";
alter policy "signed-in users read questions of readable quizzes" on public.assessment_questions rename to "signed-in users read active questions of readable assessments";
alter policy "admins only: quiz answer keys" on public.assessment_question_keys rename to "admins only: assessment answer keys";
alter policy "users read own quiz attempts; admins read all" on public.assessment_attempts rename to "users read own assessment attempts; admins read all";

-- 2. Assessments ------------------------------------------------------------------------------
create type public.assessment_type as enum ('quiz', 'knowledge_check', 'module_assessment', 'course_assessment');

alter table public.assessments
  add column assessment_type public.assessment_type not null default 'quiz',
  add column course_id uuid references public.courses (id) on delete cascade,
  add column shuffle_questions boolean not null default false,
  add column shuffle_answers boolean not null default false,
  add column show_answers_after_submission boolean not null default true,
  add column show_explanations boolean not null default true,
  add column required_for_completion boolean not null default true;
alter table public.assessments drop constraint quizzes_check;
alter table public.assessments
  add constraint assessments_one_target check (num_nonnulls(lesson_id, module_id, course_id) = 1);
create index assessments_course_idx on public.assessments (course_id);
comment on column public.assessments.pass_mark_percent is 'Passing score (0–100). Passed when the attempt percentage (2 dp) >= this value.';
comment on column public.assessments.time_limit_seconds is 'Optional time limit. Expiry is computed from the server-side start time.';
comment on column public.assessments.max_attempts is 'Null = unlimited attempts.';
comment on column public.assessments.xp_reward is 'Reserved for the XP phase; not awarded yet.';

drop policy "signed-in users read published assessments" on public.assessments;
create policy "signed-in users read published assessments" on public.assessments
  for select to authenticated
  using (
    (status = 'published'
      and (lesson_id is null or public.is_lesson_visible(lesson_id))
      and (module_id is null or public.is_module_visible(module_id))
      and (course_id is null or public.is_course_visible(course_id)))
    or (select public.is_admin()));

-- 3. Questions & options ---------------------------------------------------------------------
alter table public.assessment_questions add column is_active boolean not null default true;

create table public.assessment_question_options (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.assessment_questions (id) on delete cascade,
  option_text text not null check (length(option_text) between 1 and 1000),
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index assessment_question_options_question_idx on public.assessment_question_options (question_id, sort_order);
create trigger set_updated_at before update on public.assessment_question_options
  for each row execute function public.set_updated_at();
alter table public.assessment_question_options enable row level security;
create policy "signed-in users read options of readable questions" on public.assessment_question_options
  for select to authenticated
  using (exists (select 1 from public.assessment_questions q where q.id = question_id));  -- questions RLS applies
create policy "admins insert assessment_question_options" on public.assessment_question_options
  for insert to authenticated with check ((select public.is_admin()));
create policy "admins update assessment_question_options" on public.assessment_question_options
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admins delete assessment_question_options" on public.assessment_question_options
  for delete to authenticated using ((select public.is_admin()));

drop policy "signed-in users read active questions of readable assessments" on public.assessment_questions;
create policy "signed-in users read active questions of readable assessments" on public.assessment_questions
  for select to authenticated
  using ((is_active and exists (select 1 from public.assessments a where a.id = assessment_id))
         or (select public.is_admin()));

-- Answer keys: structured columns replace the Phase 1 free-form jsonb.
alter table public.assessment_question_keys
  add column correct_option_ids uuid[] not null default '{}',
  add column accepted_answers text[] not null default '{}',
  add column case_sensitive boolean not null default false;

-- Convert any Phase 1 jsonb options / keys into rows (keeps existing quizzes working).
do $$
declare
  q record; o jsonb; i integer; v_id uuid; v_map jsonb; v_key jsonb; v_ids uuid[];
begin
  for q in select qq.*, k.correct_answer from public.assessment_questions qq
           left join public.assessment_question_keys k on k.question_id = qq.id loop
    v_map := '{}'::jsonb; i := 0;
    for o in select * from jsonb_array_elements(q.options) loop
      i := i + 1;
      insert into public.assessment_question_options (question_id, option_text, sort_order)
      values (q.id, o ->> 'text', i) returning id into v_id;
      v_map := v_map || jsonb_build_object(o ->> 'id', v_id);
    end loop;
    v_key := q.correct_answer;
    if v_key is null then continue; end if;
    if q.question_type = 'short_answer' then
      update public.assessment_question_keys
         set accepted_answers = case when jsonb_typeof(v_key) = 'array'
                                     then array(select jsonb_array_elements_text(v_key))
                                     else array[v_key #>> '{}'] end
       where question_id = q.id;
    else
      select coalesce(array_agg((v_map ->> x)::uuid), '{}') into v_ids
      from (select jsonb_array_elements_text(case when jsonb_typeof(v_key) = 'array' then v_key else jsonb_build_array(v_key) end) as x) s
      where v_map ? x;
      update public.assessment_question_keys set correct_option_ids = v_ids where question_id = q.id;
    end if;
  end loop;
end $$;

alter table public.assessment_question_keys drop column correct_answer;
alter table public.assessment_questions drop column options;
comment on table public.assessment_question_keys is
  'Protected scoring data (admin-only). Learners never read this table; scoring runs in SECURITY DEFINER functions.';

-- 4. Attempts --------------------------------------------------------------------------------
create type public.attempt_status as enum ('in_progress', 'submitted');

alter table public.assessment_attempts
  drop column answers,
  add column attempt_number integer,
  add column status public.attempt_status not null default 'in_progress',
  add column expires_at timestamptz,
  add column submission_reason text check (submission_reason in ('learner', 'time_limit')),
  add column updated_at timestamptz not null default now();
update public.assessment_attempts a set
  attempt_number = n.rn,
  status = case when a.submitted_at is null then 'in_progress' else 'submitted' end::public.attempt_status
from (select id, row_number() over (partition by user_id, assessment_id order by started_at, id) rn
      from public.assessment_attempts) n
where n.id = a.id;
alter table public.assessment_attempts
  alter column attempt_number set not null,
  add constraint assessment_attempts_number_positive check (attempt_number > 0),
  add constraint assessment_attempts_number_unique unique (user_id, assessment_id, attempt_number),
  add constraint assessment_attempts_result_consistent check (
    (status = 'in_progress' and submitted_at is null and passed is null and percent is null)
    or (status = 'submitted' and submitted_at is not null and passed is not null and percent is not null
        and points_earned is not null and points_available is not null));
drop index public.assessment_attempts_user_assessment_idx;  -- covered by the unique constraint
create unique index assessment_attempts_one_active on public.assessment_attempts (user_id, assessment_id)
  where status = 'in_progress';
create trigger set_updated_at before update on public.assessment_attempts
  for each row execute function public.set_updated_at();

-- Per-attempt snapshot: what was presented (order, wording, options), the answer key at
-- the time the attempt started, the learner's response and the scored result.
create table public.assessment_attempt_questions (
  id                  uuid primary key default gen_random_uuid(),
  attempt_id          uuid not null references public.assessment_attempts (id) on delete cascade,
  question_id         uuid references public.assessment_questions (id) on delete set null,
  position            integer not null check (position > 0),
  question_type       public.question_type not null,
  prompt              text not null,
  code                jsonb,
  points              integer not null check (points > 0),
  options             jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  -- protected snapshot (never returned before submission)
  correct_option_ids  uuid[] not null default '{}',
  accepted_answers    text[] not null default '{}',
  case_sensitive      boolean not null default false,
  explanation         text,
  -- learner response
  selected_option_ids uuid[] not null default '{}',
  text_response       text check (text_response is null or length(text_response) <= 500),
  answered_at         timestamptz,
  -- result
  is_correct          boolean,
  points_earned       integer check (points_earned is null or points_earned >= 0),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (attempt_id, position)
);
create index assessment_attempt_questions_question_idx on public.assessment_attempt_questions (question_id);
create trigger set_updated_at before update on public.assessment_attempt_questions
  for each row execute function public.set_updated_at();
alter table public.assessment_attempt_questions enable row level security;
-- No learner policies: learners read their attempts through get_assessment_attempt(), which
-- applies the assessment's feedback settings. Admins may read for support.
create policy "admins read attempt questions" on public.assessment_attempt_questions
  for select to authenticated using ((select public.is_admin()));

-- 5. Validation --------------------------------------------------------------------------------
-- Problems that make an assessment unusable. Empty array = valid.
create or replace function public.assessment_problems(p_assessment_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  with qs as (
    select q.id, q.question_type, q.points,
           (select count(*) from public.assessment_question_options o where o.question_id = q.id) as n_options,
           k.question_id is not null as has_key,
           coalesce(cardinality(k.correct_option_ids), 0) as n_correct,
           coalesce(cardinality(k.accepted_answers), 0) as n_accepted,
           coalesce((select bool_and(exists (select 1 from public.assessment_question_options o where o.id = c and o.question_id = q.id))
                     from unnest(k.correct_option_ids) c), true) as keys_match
    from public.assessment_questions q
    left join public.assessment_question_keys k on k.question_id = q.id
    where q.assessment_id = p_assessment_id and q.is_active
  )
  select coalesce(array_agg(problem), '{}') from (
    select 'Assessment not found' as problem where not exists (select 1 from public.assessments where id = p_assessment_id)
    union all
    select 'No active questions' where not exists (select 1 from qs)
    union all
    select format('Question %s has no answer key', id) from qs where not has_key
    union all
    select format('Question %s needs at least two options', id) from qs
      where question_type in ('single_choice', 'multiple_choice') and n_options < 2
    union all
    select format('Question %s (true/false) needs exactly two options', id) from qs
      where question_type = 'true_false' and n_options <> 2
    union all
    select format('Question %s needs exactly one correct option', id) from qs
      where has_key and question_type in ('single_choice', 'true_false') and n_correct <> 1
    union all
    select format('Question %s needs at least one correct option', id) from qs
      where has_key and question_type = 'multiple_choice' and n_correct < 1
    union all
    select format('Question %s has a correct option that does not belong to it', id) from qs where not keys_match
    union all
    select format('Question %s needs at least one accepted answer', id) from qs
      where has_key and question_type = 'short_answer' and n_accepted < 1
  ) p;
$$;
revoke execute on function public.assessment_problems(uuid) from public, anon;
grant execute on function public.assessment_problems(uuid) to authenticated;

-- Invalid assessments can't be published.
create or replace function public.assert_assessment_publishable()
returns trigger
language plpgsql
set search_path = ''
as $$
declare v_problems text[];
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    v_problems := public.assessment_problems(new.id);
    if cardinality(v_problems) > 0 then
      raise exception 'Assessment cannot be published: %', array_to_string(v_problems, '; ') using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
create trigger assert_publishable before insert or update of status on public.assessments
  for each row execute function public.assert_assessment_publishable();

-- 6. Access -------------------------------------------------------------------------------------
create or replace function public.can_access_assessment(p_user_id uuid, p_assessment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_user_id is null then false
    when p_user_id is distinct from auth.uid() and not public.is_admin() then false
    when exists (select 1 from public.user_roles where user_id = p_user_id and role_id = 'admin')
      then exists (select 1 from public.assessments where id = p_assessment_id)
    else coalesce((
      select a.status = 'published' and case
        when a.lesson_id is not null then public.can_access_lesson(p_user_id, a.lesson_id)
        when a.module_id is not null then public.is_module_visible(a.module_id)
          and public.is_module_unlocked(p_user_id, a.module_id)
          and exists (select 1 from public.modules m join public.courses c on c.id = m.course_id
                      join public.enrolments e on e.path_id = c.path_id
                      where m.id = a.module_id and e.user_id = p_user_id and e.status <> 'withdrawn')
        else public.is_course_visible(a.course_id)
          and public.is_course_unlocked(p_user_id, a.course_id)
          and exists (select 1 from public.courses c join public.enrolments e on e.path_id = c.path_id
                      where c.id = a.course_id and e.user_id = p_user_id and e.status <> 'withdrawn')
      end
      from public.assessments a where a.id = p_assessment_id), false)
  end;
$$;
revoke execute on function public.can_access_assessment(uuid, uuid) from public, anon;
grant execute on function public.can_access_assessment(uuid, uuid) to authenticated;

-- 7. Scoring & completion (internal) ---------------------------------------------------------------
create or replace function public.normalise_answer(p_text text, p_case_sensitive boolean)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_case_sensitive then v else lower(v) end
  from (select regexp_replace(btrim(coalesce(p_text, '')), '\s+', ' ', 'g') as v) s;
$$;

create or replace function public.same_uuid_set(a uuid[], b uuid[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce((select array_agg(distinct x order by x) from unnest(a) x), '{}')
       = coalesce((select array_agg(distinct x order by x) from unnest(b) x), '{}');
$$;

-- A lesson completed by assessment is satisfied when every required published assessment
-- attached to it has a passing attempt (or, if none is required, any attached one is passed).
create or replace function public.lesson_assessments_satisfied(p_user_id uuid, p_lesson_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with a as (
    select id, required_for_completion,
           exists (select 1 from public.assessment_attempts t
                   where t.assessment_id = x.id and t.user_id = p_user_id and t.passed) as passed
    from public.assessments x
    where x.lesson_id = p_lesson_id and x.status = 'published'
  )
  select case
    when exists (select 1 from a where required_for_completion) then not exists (select 1 from a where required_for_completion and not passed)
    else exists (select 1 from a where passed)
  end;
$$;

-- Scores an in-progress attempt from its snapshot and applies completion. Idempotent: does
-- nothing for an already submitted attempt. Not callable by API roles.
create or replace function public.finalize_assessment_attempt(p_attempt_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt   public.assessment_attempts;
  v_a         public.assessments;
  v_earned    integer;
  v_available integer;
  v_percent   numeric(5,2);
  v_course    uuid;
begin
  select * into v_attempt from public.assessment_attempts where id = p_attempt_id for update;
  if not found or v_attempt.status <> 'in_progress' then return; end if;
  select * into v_a from public.assessments where id = v_attempt.assessment_id;

  update public.assessment_attempt_questions aq set
    is_correct = r.ok,
    points_earned = case when r.ok then aq.points else 0 end
  from (
    select q.id, case
      when q.question_type in ('single_choice', 'true_false')
        then cardinality(q.selected_option_ids) = 1 and public.same_uuid_set(q.selected_option_ids, q.correct_option_ids)
      when q.question_type = 'multiple_choice'
        then cardinality(q.correct_option_ids) > 0 and public.same_uuid_set(q.selected_option_ids, q.correct_option_ids)
      when q.question_type = 'short_answer'
        then public.normalise_answer(q.text_response, q.case_sensitive) <> ''
         and public.normalise_answer(q.text_response, q.case_sensitive) in
             (select public.normalise_answer(x, q.case_sensitive) from unnest(q.accepted_answers) x)
      else false
    end as ok
    from public.assessment_attempt_questions q where q.attempt_id = p_attempt_id
  ) r
  where aq.id = r.id;

  select coalesce(sum(points_earned), 0), coalesce(sum(points), 0) into v_earned, v_available
  from public.assessment_attempt_questions where attempt_id = p_attempt_id;

  -- Percentage is stored to 2 dp (half-up) and pass/fail compares that stored value, so the
  -- percentage shown to the learner is exactly the one that decided the result.
  v_percent := case when v_available > 0 then round(v_earned * 100.0 / v_available, 2) else 0 end;

  update public.assessment_attempts set
    status = 'submitted',
    submitted_at = now(),
    submission_reason = p_reason,
    points_earned = v_earned,
    points_available = v_available,
    percent = v_percent,
    passed = v_available > 0 and v_percent >= v_a.pass_mark_percent
  where id = p_attempt_id;

  -- Lesson completion for assessment-completed lessons (same transaction).
  if v_a.lesson_id is not null
     and exists (select 1 from public.lessons where id = v_a.lesson_id and completion_type = 'assessment')
     and public.lesson_assessments_satisfied(v_attempt.user_id, v_a.lesson_id) then
    insert into public.lesson_progress as lp (user_id, lesson_id, status, completed_at)
    values (v_attempt.user_id, v_a.lesson_id, 'completed', now())
    on conflict (user_id, lesson_id) do update set
      status = 'completed',
      completed_at = coalesce(lp.completed_at, now()),
      last_viewed_at = now();
    select m.course_id into v_course from public.lessons l join public.modules m on m.id = l.module_id where l.id = v_a.lesson_id;
    perform public.recalculate_course_progress(v_attempt.user_id, v_course);
  end if;
end;
$$;
revoke execute on function public.finalize_assessment_attempt(uuid, text) from public, anon, authenticated;
revoke execute on function public.lesson_assessments_satisfied(uuid, uuid) from public, anon;
grant execute on function public.lesson_assessments_satisfied(uuid, uuid) to authenticated;

-- 8. Learner API ------------------------------------------------------------------------------------
-- Starts a new attempt, or returns the learner's active one (refresh-safe).
create or replace function public.start_assessment_attempt(p_assessment_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user    uuid := auth.uid();
  v_a       public.assessments;
  v_active  public.assessment_attempts;
  v_used    integer;
  v_attempt uuid;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v_a from public.assessments where id = p_assessment_id;
  if not found or (v_a.status <> 'published' and not public.is_admin()) then
    raise exception 'Assessment not found' using errcode = 'P0002';
  end if;
  if not public.is_admin() and not exists (
    select 1 from public.enrolments e
    where e.user_id = v_user and e.status <> 'withdrawn'
      and e.path_id = (select c.path_id from public.courses c where c.id = coalesce(
            v_a.course_id,
            (select m.course_id from public.modules m where m.id = coalesce(
               v_a.module_id, (select l.module_id from public.lessons l where l.id = v_a.lesson_id)))))) then
    raise exception 'You are not enrolled in this learning path' using errcode = '42501';
  end if;
  if not public.can_access_assessment(v_user, p_assessment_id) then
    raise exception 'This assessment is locked until its prerequisites are completed' using errcode = '42501';
  end if;
  if cardinality(public.assessment_problems(p_assessment_id)) > 0 then
    raise exception 'This assessment isn''t available yet' using errcode = '42501';
  end if;

  -- Serialise starts for this learner + assessment (double clicks, parallel tabs).
  perform pg_advisory_xact_lock(hashtextextended('assessment:' || v_user::text || ':' || p_assessment_id::text, 0));

  select * into v_active from public.assessment_attempts
  where user_id = v_user and assessment_id = p_assessment_id and status = 'in_progress';
  if found then
    if v_active.expires_at is null or v_active.expires_at > now() then
      return v_active.id;
    end if;
    perform public.finalize_assessment_attempt(v_active.id, 'time_limit');
  end if;

  select count(*) into v_used from public.assessment_attempts where user_id = v_user and assessment_id = p_assessment_id;
  if v_a.max_attempts is not null and v_used >= v_a.max_attempts then
    raise exception 'You have used all % attempts for this assessment', v_a.max_attempts using errcode = '42501';
  end if;

  insert into public.assessment_attempts (user_id, assessment_id, attempt_number, status, started_at, expires_at)
  values (v_user, p_assessment_id,
          coalesce((select max(attempt_number) from public.assessment_attempts where user_id = v_user and assessment_id = p_assessment_id), 0) + 1,
          'in_progress', now(),
          case when v_a.time_limit_seconds is not null then now() + make_interval(secs => v_a.time_limit_seconds) end)
  returning id into v_attempt;

  -- Stable question set and order for this attempt (shuffled once, here).
  insert into public.assessment_attempt_questions
    (attempt_id, question_id, position, question_type, prompt, code, points, options,
     correct_option_ids, accepted_answers, case_sensitive, explanation)
  select v_attempt, q.id,
         row_number() over (order by case when v_a.shuffle_questions then random() else 0 end, q.sort_order, q.id),
         q.question_type, q.prompt, q.code, q.points,
         coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'text', o.option_text)
                                    order by case when v_a.shuffle_answers and q.question_type <> 'true_false' then random() else 0 end,
                                             o.sort_order, o.id)
                   from public.assessment_question_options o where o.question_id = q.id), '[]'::jsonb),
         k.correct_option_ids, k.accepted_answers, k.case_sensitive, k.explanation
  from public.assessment_questions q
  join public.assessment_question_keys k on k.question_id = q.id
  where q.assessment_id = p_assessment_id and q.is_active;

  return v_attempt;
end;
$$;

-- Saves (or clears) the learner's answer to one question of their active attempt.
create or replace function public.save_assessment_answer(p_attempt_question_id uuid, p_option_ids uuid[], p_text text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_q    public.assessment_attempt_questions;
  v_att  public.assessment_attempts;
  v_ids  uuid[] := coalesce(p_option_ids, '{}');
  v_text text := nullif(btrim(coalesce(p_text, '')), '');
  v_has  boolean;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v_q from public.assessment_attempt_questions where id = p_attempt_question_id;
  if found then select * into v_att from public.assessment_attempts where id = v_q.attempt_id for update; end if;
  if not found or v_att.user_id <> v_user then
    raise exception 'Attempt not found' using errcode = 'P0002';
  end if;
  if v_att.status <> 'in_progress' then
    raise exception 'This attempt has already been submitted' using errcode = '42501';
  end if;
  -- A few seconds of grace absorb network latency for answers given just before time ran out.
  if v_att.expires_at is not null and v_att.expires_at + interval '5 seconds' <= now() then
    perform public.finalize_assessment_attempt(v_att.id, 'time_limit');
    return jsonb_build_object('saved', false, 'expired', true);
  end if;

  if v_q.question_type = 'short_answer' then
    if v_text is not null and length(v_text) > 500 then
      raise exception 'Answers can be at most 500 characters' using errcode = '22001';
    end if;
    v_ids := '{}';
    v_has := v_text is not null;
  else
    v_text := null;
    v_ids := coalesce((select array_agg(distinct x) from unnest(v_ids) x), '{}');
    if exists (select 1 from unnest(v_ids) x
               where not exists (select 1 from jsonb_array_elements(v_q.options) o where (o ->> 'id')::uuid = x)) then
      raise exception 'Invalid answer option' using errcode = '22023';
    end if;
    if v_q.question_type in ('single_choice', 'true_false') and cardinality(v_ids) > 1 then
      raise exception 'Choose one answer' using errcode = '22023';
    end if;
    v_has := cardinality(v_ids) > 0;
  end if;

  update public.assessment_attempt_questions set
    selected_option_ids = v_ids,
    text_response = v_text,
    answered_at = case when v_has then now() end
  where id = p_attempt_question_id;

  return jsonb_build_object('saved', true, 'expired', false, 'answered', v_has);
end;
$$;

-- Learner-safe view of an attempt. Before submission: questions, options and saved answers
-- only. After submission: the result, plus correct answers / explanations only when the
-- assessment's feedback settings allow them. Expired timed attempts are scored first.
create or replace function public.get_assessment_attempt(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_att  public.assessment_attempts;
  v_a    public.assessments;
  v_done boolean;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v_att from public.assessment_attempts where id = p_attempt_id;
  if not found or (v_att.user_id <> v_user and not public.is_admin()) then
    raise exception 'Attempt not found' using errcode = 'P0002';
  end if;
  if v_att.status = 'in_progress' and v_att.expires_at is not null and v_att.expires_at <= now() then
    perform public.finalize_assessment_attempt(v_att.id, 'time_limit');
    select * into v_att from public.assessment_attempts where id = p_attempt_id;
  end if;
  select * into v_a from public.assessments where id = v_att.assessment_id;
  v_done := v_att.status = 'submitted';

  return jsonb_build_object(
    'server_now', now(),
    'attempt', jsonb_build_object(
      'id', v_att.id, 'attempt_number', v_att.attempt_number, 'status', v_att.status,
      'started_at', v_att.started_at, 'expires_at', v_att.expires_at, 'submitted_at', v_att.submitted_at,
      'submission_reason', v_att.submission_reason, 'points_earned', v_att.points_earned,
      'points_available', v_att.points_available, 'percent', v_att.percent, 'passed', v_att.passed),
    'assessment', jsonb_build_object(
      'id', v_a.id, 'title', v_a.title, 'description', v_a.description, 'assessment_type', v_a.assessment_type,
      'pass_mark_percent', v_a.pass_mark_percent, 'time_limit_seconds', v_a.time_limit_seconds,
      'max_attempts', v_a.max_attempts, 'required_for_completion', v_a.required_for_completion,
      'show_answers_after_submission', v_a.show_answers_after_submission,
      'show_explanations', v_a.show_explanations, 'lesson_id', v_a.lesson_id),
    'questions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', q.id, 'position', q.position, 'question_type', q.question_type, 'prompt', q.prompt,
          'code', q.code, 'points', q.points, 'options', q.options,
          'selected_option_ids', to_jsonb(q.selected_option_ids), 'text_response', q.text_response,
          'answered', q.answered_at is not null)
        || case when v_done then jsonb_build_object('is_correct', q.is_correct, 'points_earned', q.points_earned) else '{}'::jsonb end
        || case when v_done and v_a.show_answers_after_submission
                then jsonb_build_object('correct_option_ids', to_jsonb(q.correct_option_ids),
                                        'accepted_answer', q.accepted_answers[1])
                else '{}'::jsonb end
        || case when v_done and v_a.show_explanations then jsonb_build_object('explanation', q.explanation) else '{}'::jsonb end
        order by q.position)
      from public.assessment_attempt_questions q where q.attempt_id = v_att.id), '[]'::jsonb)
  );
end;
$$;

-- Submits the learner's attempt and returns the result. Safe to call repeatedly.
create or replace function public.submit_assessment_attempt(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user    uuid := auth.uid();
  v_att     public.assessment_attempts;
  v_a       public.assessments;
  v_already boolean;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v_att from public.assessment_attempts where id = p_attempt_id for update;
  if not found or v_att.user_id <> v_user then
    raise exception 'Attempt not found' using errcode = 'P0002';
  end if;
  v_already := v_att.status = 'submitted';
  if not v_already then
    perform public.finalize_assessment_attempt(
      p_attempt_id,
      case when v_att.expires_at is not null and v_att.expires_at <= now() then 'time_limit' else 'learner' end);
    select * into v_att from public.assessment_attempts where id = p_attempt_id;
  end if;
  select * into v_a from public.assessments where id = v_att.assessment_id;

  return jsonb_build_object(
    'attempt_id', v_att.id, 'attempt_number', v_att.attempt_number, 'already_submitted', v_already,
    'points_earned', v_att.points_earned, 'points_available', v_att.points_available,
    'percent', v_att.percent, 'passed', v_att.passed, 'pass_mark_percent', v_a.pass_mark_percent,
    'submission_reason', v_att.submission_reason,
    'lesson_completed', v_a.lesson_id is not null and exists (
      select 1 from public.lesson_progress where user_id = v_user and lesson_id = v_a.lesson_id and status = 'completed'));
end;
$$;

revoke execute on function public.start_assessment_attempt(uuid) from public, anon;
revoke execute on function public.save_assessment_answer(uuid, uuid[], text) from public, anon;
revoke execute on function public.get_assessment_attempt(uuid) from public, anon;
revoke execute on function public.submit_assessment_attempt(uuid) from public, anon;
grant execute on function public.start_assessment_attempt(uuid) to authenticated;
grant execute on function public.save_assessment_answer(uuid, uuid[], text) to authenticated;
grant execute on function public.get_assessment_attempt(uuid) to authenticated;
grant execute on function public.submit_assessment_attempt(uuid) to authenticated;
