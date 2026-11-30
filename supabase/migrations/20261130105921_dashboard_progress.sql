-- =============================================================================
-- The Code Corner — Phase 3: learner dashboard & roadmap
--
-- Design decision: no new activity/progress tables. Resume, recent activity and the
-- weekly summary are derived from timestamps that already exist
-- (lesson_progress.started_at / last_viewed_at / completed_at, course_progress.completed_at,
-- enrolments.enrolled_at). This keeps a single source of truth for progress.
--
-- 1. lessons.is_required: optional lessons don't count towards course/path completion.
-- 2. Completion helpers count only published, required lessons. A course with no required
--    lessons never blocks the course after it.
-- 3. weekly_learning_targets.target_active_days: the activity-based measure used for the
--    weekly target (we don't track study time, so we never claim hours).
-- 4. ensure_default_enrolment(): safe, idempotent recovery when an onboarded learner is
--    missing their default-path enrolment.
-- 5. Prerequisites are enforced for learners (the Phase 1 testing switch is turned off;
--    administrators still bypass locks for testing).
-- =============================================================================

-- 1. Required / optional lessons ------------------------------------------------
alter table public.lessons add column is_required boolean not null default true;
comment on column public.lessons.is_required is
  'Required lessons count towards course and path completion; optional lessons do not.';

-- 2. Completion helpers ------------------------------------------------------------
-- Published, required lessons in published modules of a course.
create or replace function public.course_lesson_ids(p_course_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.id
  from public.lessons l
  join public.modules m on m.id = l.module_id
  where m.course_id = p_course_id
    and m.status = 'published'
    and l.status = 'published'
    and l.is_required;
$$;

create or replace function public.is_module_completed(p_user_id uuid, p_module_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1
    from public.lessons l
    where l.module_id = p_module_id and l.status = 'published' and l.is_required
      and not exists (
        select 1 from public.lesson_progress lp
        where lp.user_id = p_user_id and lp.lesson_id = l.id and lp.status = 'completed'
      )
  );
$$;

-- Complete when no required lesson is left incomplete. A course with no required lessons
-- is therefore treated as satisfied for prerequisites (it can't block the next course).
-- course_progress still only reports "completed" when total_lessons > 0.
create or replace function public.is_course_completed(p_user_id uuid, p_course_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1
    from public.course_lesson_ids(p_course_id) as lesson(id)
    where not exists (
      select 1 from public.lesson_progress lp
      where lp.user_id = p_user_id and lp.lesson_id = lesson.id and lp.status = 'completed'
    )
  );
$$;

-- 3. Weekly target measure -----------------------------------------------------------
alter table public.weekly_learning_targets
  add column target_active_days integer not null default 3 check (target_active_days between 1 and 7);
comment on column public.weekly_learning_targets.target_active_days is
  'Number of active learning days per week (Mon–Sun, learner time zone) that meets this target.';

update public.weekly_learning_targets set target_active_days = case id
  when '1-2-hours' then 2
  when '3-5-hours' then 3
  when '6-8-hours' then 4
  when '9-hours'   then 5
  else target_active_days end;

-- 4. Enrolment recovery ---------------------------------------------------------------
create or replace function public.ensure_default_enrolment()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user      uuid := auth.uid();
  v_done      boolean;
  v_path_slug text;
  v_path_id   uuid;
  v_id        uuid;
  v_status    public.enrolment_status;
  v_created   boolean := false;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  select onboarding_completed into v_done from public.profiles where id = v_user;
  if not coalesce(v_done, false) then
    raise exception 'Onboarding is not complete' using errcode = '42501';
  end if;

  select value #>> '{}' into v_path_slug from public.platform_settings where key = 'default_learning_path';
  select id into v_path_id from public.learning_paths where slug = v_path_slug and status = 'published';
  if v_path_id is null then
    return jsonb_build_object('enrolment_id', null, 'created', false, 'status', null, 'path_slug', null);
  end if;

  insert into public.enrolments (user_id, path_id, status)
  values (v_user, v_path_id, 'active')
  on conflict (user_id, path_id) do nothing
  returning id, status into v_id, v_status;
  v_created := v_id is not null;

  if v_id is null then
    -- Already exists (possibly withdrawn): never duplicate, never silently re-activate.
    select id, status into v_id, v_status from public.enrolments where user_id = v_user and path_id = v_path_id;
  end if;

  return jsonb_build_object('enrolment_id', v_id, 'created', v_created, 'status', v_status, 'path_slug', v_path_slug);
end;
$$;

revoke execute on function public.ensure_default_enrolment() from public, anon;
grant execute on function public.ensure_default_enrolment() to authenticated;

-- 5. Enforce prerequisites for learners ----------------------------------------------------
update public.platform_settings set value = 'true'::jsonb where key = 'enforce_prerequisites';

-- Supports "recently active lesson" lookups for a learner.
create index if not exists lesson_progress_user_viewed_idx on public.lesson_progress (user_id, last_viewed_at desc);
