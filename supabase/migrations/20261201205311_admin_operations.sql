-- =============================================================================
-- The Code Corner — Phase 10 (part 2): trusted administrative operations
--
-- Progress corrections, enrolment and role changes, achievement award/revoke, reordering,
-- level table replacement, audited XP adjustments and certificate revocation/reissue,
-- platform settings and the operational report. Every function re-checks the admin role,
-- validates its input, requires a reason where the change matters and writes to the audit log.
-- =============================================================================

-- 6. Trusted admin operations ------------------------------------------------------------------------------------
create or replace function public.require_admin_reason(p_reason text, p_min integer default 10)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if char_length(btrim(coalesce(p_reason, ''))) < p_min then
    raise exception 'Give a reason of at least % characters', p_min using errcode = '22023';
  end if;
  return btrim(p_reason);
end;
$$;

-- Reorders siblings in one step (sort_order 10, 20, 30…) and writes one audit entry.
create or replace function public.admin_reorder(p_table text, p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent text := case p_table
    when 'learning_paths' then null when 'courses' then 'path_id' when 'modules' then 'course_id' when 'lessons' then 'module_id'
    when 'assessment_questions' then 'assessment_id' when 'assessment_question_options' then 'question_id' when 'exercises' then 'lesson_id'
    when 'exercise_hints' then 'exercise_id' when 'project_requirements' then 'project_id' when 'project_rubric_criteria' then 'project_id'
    when 'project_deliverables' then 'project_id' when 'project_critical_requirements' then 'project_id' when 'lesson_resources' then 'lesson_id'
    when 'achievements' then null else 'invalid' end;
  v_count integer;
  v_parents integer;
begin
  if not public.is_admin() then raise exception 'Only administrators can reorder content' using errcode = '42501'; end if;
  if v_parent = 'invalid' then raise exception 'This list can''t be reordered' using errcode = '22023'; end if;
  if p_ids is null or cardinality(p_ids) = 0 or cardinality(p_ids) > 500 or (select count(distinct x) from unnest(p_ids) x) <> cardinality(p_ids) then
    raise exception 'Invalid order' using errcode = '22023';
  end if;
  execute format('select count(*) from public.%I where id = any ($1)', p_table) into v_count using p_ids;
  if v_count <> cardinality(p_ids) then raise exception 'Some items no longer exist; reload and try again' using errcode = '40001'; end if;
  if v_parent is not null then
    execute format('select count(distinct %I) from public.%I where id = any ($1)', v_parent, p_table) into v_parents using p_ids;
    if v_parents <> 1 then raise exception 'Items must share the same parent' using errcode = '22023'; end if;
    -- Every sibling must be included, so the order is complete and unambiguous.
    execute format('select count(*) from public.%I where %I = (select %I from public.%I where id = $1)', p_table, v_parent, v_parent, p_table)
      into v_count using p_ids[1];
    if v_count <> cardinality(p_ids) then raise exception 'The list changed since you opened it; reload and try again' using errcode = '40001'; end if;
  end if;
  perform set_config('app.audit_reorder', 'on', true);
  execute format('update public.%I t set sort_order = o.n * 10 from unnest($1) with ordinality o(id, n) where t.id = o.id and t.sort_order is distinct from o.n * 10', p_table) using p_ids;
  perform set_config('app.audit_reorder', 'off', true);
  perform public.write_audit(p_table || '.reordered', p_table, p_ids[1]::text, null, null, jsonb_build_object('order', to_jsonb(p_ids)));
end;
$$;

-- Controlled lesson progress correction. Completion can only be recorded for reading lessons
-- (assessment, challenge and project lessons must be passed genuinely); resetting is allowed for
-- any lesson. Course progress and path completion are recalculated. XP already awarded stays in
-- the ledger (re-completing never awards twice); use an XP adjustment if it must be reversed.
create or replace function public.admin_correct_lesson_progress(p_user_id uuid, p_lesson_id uuid, p_action text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_lesson public.lessons;
  v_course uuid;
  v_path uuid;
  v_before public.lesson_progress;
  v_course_before numeric;
  v_course_after numeric;
  v_enrolment_reopened boolean := false;
  v_cert boolean;
begin
  if not public.is_admin() then raise exception 'Only administrators can correct progress' using errcode = '42501'; end if;
  v_reason := public.require_admin_reason(p_reason, 10);
  if p_action not in ('complete', 'reset') then raise exception 'Invalid correction' using errcode = '22023'; end if;
  select * into v_lesson from public.lessons where id = p_lesson_id;
  if not found then raise exception 'Lesson not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from auth.users where id = p_user_id) then raise exception 'Learner not found' using errcode = 'P0002'; end if;
  select m.course_id, c.path_id into v_course, v_path from public.modules m join public.courses c on c.id = m.course_id where m.id = v_lesson.module_id;
  if not exists (select 1 from public.enrolments where user_id = p_user_id and path_id = v_path) then
    raise exception 'The learner isn''t enrolled in this lesson''s learning path' using errcode = '22023';
  end if;
  select * into v_before from public.lesson_progress where user_id = p_user_id and lesson_id = p_lesson_id;
  select percent_complete into v_course_before from public.course_progress where user_id = p_user_id and course_id = v_course;

  if p_action = 'complete' then
    if v_lesson.completion_type <> 'manual' then
      raise exception 'Only reading lessons can be marked complete. Assessment, SQL challenge and project lessons are completed by passing them.' using errcode = '22023';
    end if;
    if v_before.status = 'completed' then raise exception 'The lesson is already complete' using errcode = '22023'; end if;
    insert into public.lesson_progress (user_id, lesson_id, status, started_at, last_viewed_at, completed_at)
    values (p_user_id, p_lesson_id, 'completed', now(), now(), now())
    on conflict (user_id, lesson_id) do update set status = 'completed', completed_at = now();
  else
    if v_before.id is null or v_before.status <> 'completed' then raise exception 'The lesson isn''t complete, so there is nothing to reset' using errcode = '22023'; end if;
    update public.lesson_progress set status = 'in_progress', completed_at = null where id = v_before.id;
  end if;

  perform public.recalculate_course_progress(p_user_id, v_course);
  select percent_complete into v_course_after from public.course_progress where user_id = p_user_id and course_id = v_course;
  -- A reset can make a completed path incomplete again: reopen the enrolment.
  if p_action = 'reset' then
    update public.enrolments set status = 'active', completed_at = null
     where user_id = p_user_id and path_id = v_path and status = 'completed'
       and exists (select 1 from public.courses c where c.path_id = v_path and c.status = 'published' and not public.is_course_completed(p_user_id, c.id));
    v_enrolment_reopened := found;
  end if;
  v_cert := exists (select 1 from public.certificates where user_id = p_user_id and path_id = v_path and status = 'active');

  perform public.write_audit('progress.' || case when p_action = 'complete' then 'lesson_completed' else 'lesson_reset' end, 'lesson_progress',
    p_user_id::text || '/' || p_lesson_id::text, v_lesson.title, v_reason,
    jsonb_build_object('learner_id', p_user_id, 'lesson_id', p_lesson_id, 'previous_status', coalesce(v_before.status::text, 'not_started'),
                       'course_percent_before', v_course_before, 'course_percent_after', v_course_after,
                       'enrolment_reopened', v_enrolment_reopened, 'active_certificate', v_cert));
  return jsonb_build_object('course_percent_before', v_course_before, 'course_percent_after', v_course_after,
                            'enrolment_reopened', v_enrolment_reopened, 'active_certificate', v_cert);
end;
$$;

create or replace function public.admin_set_enrolment(p_user_id uuid, p_path_id uuid, p_status text, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_reason text; v_e public.enrolments; v_id uuid; v_path public.learning_paths;
begin
  if not public.is_admin() then raise exception 'Only administrators can change enrolments' using errcode = '42501'; end if;
  v_reason := public.require_admin_reason(p_reason, 10);
  if p_status not in ('active', 'withdrawn') then raise exception 'Enrolments can be set to active or withdrawn (completion comes from progress)' using errcode = '22023'; end if;
  select * into v_path from public.learning_paths where id = p_path_id;
  if not found then raise exception 'Learning path not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from auth.users where id = p_user_id) then raise exception 'Learner not found' using errcode = 'P0002'; end if;
  select * into v_e from public.enrolments where user_id = p_user_id and path_id = p_path_id;
  if not found then
    if p_status <> 'active' then raise exception 'The learner isn''t enrolled in this path' using errcode = '22023'; end if;
    if v_path.status <> 'published' then raise exception 'Learners can only be enrolled in published paths' using errcode = '22023'; end if;
    insert into public.enrolments (user_id, path_id) values (p_user_id, p_path_id) returning id into v_id;
  else
    if v_e.status::text = p_status then raise exception 'The enrolment is already %', p_status using errcode = '22023'; end if;
    if v_e.status = 'completed' and p_status = 'active' then raise exception 'A completed enrolment stays completed' using errcode = '22023'; end if;
    update public.enrolments set status = p_status::public.enrolment_status where id = v_e.id returning id into v_id;
  end if;
  -- Progress is never deleted by enrolment changes.
  perform public.write_audit('enrolment.' || case when v_e.id is null then 'created' else p_status end, 'enrolments', v_id::text, v_path.title, v_reason,
    jsonb_build_object('learner_id', p_user_id, 'path_id', p_path_id, 'previous_status', v_e.status, 'new_status', p_status));
  return v_id;
end;
$$;

create or replace function public.admin_set_user_role(p_user_id uuid, p_role text, p_grant boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_reason text; v_before text[]; v_after text[];
begin
  if not public.is_admin() then raise exception 'Only administrators can change roles' using errcode = '42501'; end if;
  v_reason := public.require_admin_reason(p_reason, 10);
  if p_role not in ('admin', 'reviewer') then raise exception 'Only the admin and reviewer roles can be changed here' using errcode = '22023'; end if;
  if not exists (select 1 from auth.users where id = p_user_id) then raise exception 'User not found' using errcode = 'P0002'; end if;
  select coalesce(array_agg(role_id order by role_id), '{}') into v_before from public.user_roles where user_id = p_user_id;
  if p_grant then
    if p_role = any (v_before) then raise exception 'The user already has this role' using errcode = '22023'; end if;
    insert into public.user_roles (user_id, role_id, granted_by) values (p_user_id, p_role, auth.uid());
  else
    if not (p_role = any (v_before)) then raise exception 'The user doesn''t have this role' using errcode = '22023'; end if;
    if p_role = 'admin' and p_user_id = auth.uid() then raise exception 'You can''t remove your own administrator role' using errcode = '42501'; end if;
    if p_role = 'admin' and (select count(*) from public.user_roles where role_id = 'admin') <= 1 then
      raise exception 'The platform needs at least one administrator' using errcode = '42501';
    end if;
    delete from public.user_roles where user_id = p_user_id and role_id = p_role;
  end if;
  select coalesce(array_agg(role_id order by role_id), '{}') into v_after from public.user_roles where user_id = p_user_id;
  perform public.write_audit('role.' || case when p_grant then 'granted' else 'removed' end, 'user_roles', p_user_id::text,
    (select coalesce(nullif(btrim(concat_ws(' ', first_name, last_name)), ''), display_name) from public.profiles where id = p_user_id), v_reason,
    jsonb_build_object('role', p_role, 'previous_roles', to_jsonb(v_before), 'new_roles', to_jsonb(v_after)));
end;
$$;

-- Achievement corrections: revoked awards stay on record (and are not re-awarded automatically).
alter table public.user_achievements
  add column awarded_by uuid references auth.users (id) on delete set null,
  add column revoked_at timestamptz,
  add column revoked_by uuid references auth.users (id) on delete set null,
  add column revoke_reason text check (revoke_reason is null or char_length(revoke_reason) <= 1000);
create index user_achievements_awarded_by_idx on public.user_achievements (awarded_by);
create index user_achievements_revoked_by_idx on public.user_achievements (revoked_by);

create or replace function public.admin_award_achievement(p_user_id uuid, p_achievement_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_reason text; v_a public.achievements; v_existing public.user_achievements;
begin
  if not public.is_admin() then raise exception 'Only administrators can award achievements' using errcode = '42501'; end if;
  v_reason := public.require_admin_reason(p_reason, 10);
  select * into v_a from public.achievements where id = p_achievement_id;
  if not found then raise exception 'Achievement not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from auth.users where id = p_user_id) then raise exception 'Learner not found' using errcode = 'P0002'; end if;
  select * into v_existing from public.user_achievements where user_id = p_user_id and achievement_id = p_achievement_id;
  if found and v_existing.revoked_at is null then raise exception 'The learner already has this achievement' using errcode = '22023'; end if;
  if found then
    update public.user_achievements set revoked_at = null, revoked_by = null, revoke_reason = null, awarded_by = auth.uid(), awarded_at = now()
     where user_id = p_user_id and achievement_id = p_achievement_id;
  else
    insert into public.user_achievements (user_id, achievement_id, awarded_by) values (p_user_id, p_achievement_id, auth.uid());
  end if;
  perform public.write_audit('achievement.awarded', 'user_achievements', p_user_id::text || '/' || p_achievement_id::text, v_a.title, v_reason,
    jsonb_build_object('learner_id', p_user_id, 'achievement_id', p_achievement_id));
end;
$$;

create or replace function public.admin_revoke_achievement(p_user_id uuid, p_achievement_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_reason text; v_ua public.user_achievements; v_title text;
begin
  if not public.is_admin() then raise exception 'Only administrators can revoke achievements' using errcode = '42501'; end if;
  v_reason := public.require_admin_reason(p_reason, 10);
  select * into v_ua from public.user_achievements where user_id = p_user_id and achievement_id = p_achievement_id;
  if not found or v_ua.revoked_at is not null then raise exception 'The learner doesn''t hold this achievement' using errcode = 'P0002'; end if;
  update public.user_achievements set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = v_reason
   where user_id = p_user_id and achievement_id = p_achievement_id;
  select title into v_title from public.achievements where id = p_achievement_id;
  perform public.write_audit('achievement.revoked', 'user_achievements', p_user_id::text || '/' || p_achievement_id::text, v_title, v_reason,
    jsonb_build_object('learner_id', p_user_id, 'achievement_id', p_achievement_id, 'awarded_at', v_ua.awarded_at));
end;
$$;

-- Revoked awards don't count anywhere.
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
                            where ua.user_id = auth.uid() and a.status = 'published' and ua.revoked_at is null),
    'pending_events', (select count(*) from public.reward_events where user_id = auth.uid() and status <> 'processed'))
  where auth.uid() is not null;
$$;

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
    (select count(*) from public.user_achievements ua join public.achievements a on a.id = ua.achievement_id
      where ua.user_id = auth.uid() and a.status = 'published' and ua.revoked_at is null)::integer
  where auth.uid() is not null;
$$;

-- XP adjustments, certificate revocation and reissue: same rules as Phase 9, now audited.
create or replace function public.admin_adjust_xp(p_user_id uuid, p_amount integer, p_reason text, p_reverses uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid; v_rev public.xp_transactions; v_total integer;
begin
  if not public.is_admin() then raise exception 'Only administrators can adjust XP' using errcode = '42501'; end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 100000 then raise exception 'Invalid amount' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'A reason is required' using errcode = '22023'; end if;
  if not exists (select 1 from auth.users where id = p_user_id) then raise exception 'Learner not found' using errcode = 'P0002'; end if;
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
  select coalesce(sum(amount), 0) into v_total from public.xp_transactions where user_id = p_user_id;
  perform public.write_audit('xp.adjusted', 'xp_transactions', v_id::text,
    (select coalesce(nullif(btrim(concat_ws(' ', first_name, last_name)), ''), display_name) from public.profiles where id = p_user_id), btrim(p_reason),
    jsonb_build_object('learner_id', p_user_id, 'amount', p_amount, 'reverses', p_reverses, 'new_total', v_total));
  return v_id;
end;
$$;

create or replace function public.revoke_certificate(p_certificate_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_c public.certificates;
begin
  if not public.is_admin() then raise exception 'Only administrators can revoke certificates' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'A reason is required' using errcode = '22023'; end if;
  update public.certificates set status = 'revoked', revoked_at = now(), revoked_by = auth.uid(), revocation_reason = btrim(p_reason)
   where id = p_certificate_id and status = 'active'
  returning * into v_c;
  if not found then raise exception 'No active certificate with that id' using errcode = 'P0002'; end if;
  perform public.write_audit('certificate.revoked', 'certificates', v_c.id::text, v_c.certificate_number, btrim(p_reason),
    jsonb_build_object('learner_id', v_c.user_id, 'holder_name', v_c.holder_name));
end;
$$;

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
  select certificate_code into v_code from public.learning_paths where id = v_old.path_id;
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
  perform public.write_audit('certificate.reissued', 'certificates', v_new::text, v_number, btrim(p_reason),
    jsonb_build_object('learner_id', v_old.user_id, 'replaces', v_old.id, 'replaced_number', v_old.certificate_number,
                       'previous_name', v_old.holder_name, 'new_name', btrim(p_holder_name)));
  return v_new;
end;
$$;

-- Replaces the level table in one step (validated when the transaction ends) with one audit entry.
create or replace function public.admin_save_levels(p_levels jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_before jsonb;
begin
  if not public.is_admin() then raise exception 'Only administrators can change levels' using errcode = '42501'; end if;
  if jsonb_typeof(p_levels) <> 'array' or jsonb_array_length(p_levels) not between 1 and 30 then raise exception 'Provide between 1 and 30 levels' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_levels) x where char_length(btrim(coalesce(x ->> 'title', ''))) not between 1 and 60
             or (x ->> 'level') !~ '^[0-9]+$' or (x ->> 'min_xp') !~ '^[0-9]+$') then
    raise exception 'Each level needs a number, a title and a whole XP threshold' using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('level', level, 'title', title, 'min_xp', min_xp) order by level) into v_before from public.xp_levels;
  set constraints public.check_xp_levels deferred;
  perform set_config('app.audit_bulk', 'on', true);  -- one summary entry below instead of one per row
  delete from public.xp_levels;
  insert into public.xp_levels (level, title, min_xp)
  select (x ->> 'level')::int, btrim(x ->> 'title'), (x ->> 'min_xp')::int from jsonb_array_elements(p_levels) x;
  perform set_config('app.audit_bulk', 'off', true);
  set constraints public.check_xp_levels immediate;
  perform public.write_audit('xp_levels.updated', 'xp_levels', null, 'Level table', null, jsonb_build_object('before', v_before, 'after', p_levels));
end;
$$;

-- 7. Settings -------------------------------------------------------------------------------------------------------
insert into public.platform_settings (key, value, description) values
  ('certificate_issuer_name', '"The Code Corner"'::jsonb, 'Issuer shown on certificates and the public verification page.'),
  ('support_email', '""'::jsonb, 'Contact address shown to learners for certificate corrections (optional).')
on conflict (key) do nothing;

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
    'revoked_at', c.revoked_at,
    'issuer', coalesce(nullif((select value #>> '{}' from public.platform_settings where key = 'certificate_issuer_name'), ''), 'The Code Corner'))
  from public.certificates c
  where p_code ~ '^[0-9a-f]{32}$' and c.verification_code = p_code;
$$;

-- Learning-resource bucket: size cap and allowed types (uploads are admin-only already).
update storage.buckets set file_size_limit = 52428800,
  allowed_mime_types = array['application/pdf', 'text/csv', 'text/plain', 'image/png', 'image/jpeg', 'image/webp', 'image/gif',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/zip', 'application/x-zip-compressed',
    'application/vnd.sqlite3', 'application/x-sqlite3', 'application/octet-stream']
where id = 'learning-resources';

-- 8. Operational report ---------------------------------------------------------------------------------------------
-- Definitions are part of the output so the admin page can show them next to each number.
create or replace function public.admin_report()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v jsonb;
begin
  if not public.is_admin() then raise exception 'Only administrators can view reports' using errcode = '42501'; end if;
  with staff as (select distinct user_id from public.user_roles where role_id in ('admin', 'reviewer')),
  learners as (select p.id from public.profiles p where p.id not in (select user_id from staff)),
  latest as (  -- latest submitted version per learner and project
    select distinct on (s.user_id, s.project_id) s.*, p.kind from public.project_submissions s join public.projects p on p.id = s.project_id
    where s.status <> 'draft' and s.user_id in (select id from learners)
    order by s.user_id, s.project_id, s.submission_number desc)
  select jsonb_build_object(
    'learners', jsonb_build_object(
      'total', (select count(*) from learners),
      'onboarded', (select count(*) from public.profiles where onboarding_completed and id in (select id from learners)),
      'active_enrolments', (select count(*) from public.enrolments where status = 'active' and user_id in (select id from learners)),
      'completed_enrolments', (select count(*) from public.enrolments where status = 'completed' and user_id in (select id from learners)),
      'withdrawn_enrolments', (select count(*) from public.enrolments where status = 'withdrawn' and user_id in (select id from learners))),
    'paths', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'status', p.status,
        'active', (select count(*) from public.enrolments e where e.path_id = p.id and e.status = 'active' and e.user_id in (select id from learners)),
        'completed', (select count(*) from public.enrolments e where e.path_id = p.id and e.status = 'completed' and e.user_id in (select id from learners)),
        'stages', (select coalesce(jsonb_agg(jsonb_build_object('course', st.title, 'learners', st.n) order by st.ord), '[]'::jsonb) from (
            select c.title, c.sort_order as ord, count(e.id) as n
            from public.enrolments e
            cross join lateral (select c2.* from public.courses c2 where c2.path_id = p.id and c2.status = 'published'
                                and not public.is_course_completed(e.user_id, c2.id) order by c2.sort_order limit 1) c
            where e.path_id = p.id and e.status = 'active' and e.user_id in (select id from learners)
            group by c.title, c.sort_order) st)) order by p.sort_order) from public.learning_paths p where p.status <> 'archived'), '[]'::jsonb),
    'assessments', coalesce((select jsonb_agg(x order by x ->> 'title') from (
        select jsonb_build_object('id', a.id, 'title', a.title, 'required', a.required_for_completion,
          'attempts', count(t.id) filter (where t.status = 'submitted'),
          'passed_attempts', count(t.id) filter (where t.status = 'submitted' and t.passed),
          'learners_attempted', count(distinct t.user_id) filter (where t.status = 'submitted'),
          'learners_passed', count(distinct t.user_id) filter (where t.status = 'submitted' and t.passed)) as x
        from public.assessments a left join public.assessment_attempts t on t.assessment_id = a.id and t.user_id in (select id from learners)
        where a.status = 'published' group by a.id) q), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'kind', p.kind,
        'awaiting_review', (select count(*) from latest l where l.project_id = p.id and l.status in ('submitted', 'under_review')),
        'changes_requested', (select count(*) from latest l where l.project_id = p.id and l.status = 'changes_requested'),
        'not_passed', (select count(*) from latest l where l.project_id = p.id and l.status = 'not_passed'),
        'passed', (select count(*) from latest l where l.project_id = p.id and l.status = 'passed')) order by p.sort_order)
      from public.projects p where p.status <> 'archived'), '[]'::jsonb),
    'reviews', jsonb_build_object(
      'awaiting', (select count(*) from public.project_submissions where status = 'submitted'),
      'in_review', (select count(*) from public.project_submissions where status = 'under_review'),
      'capstones_awaiting', (select count(*) from public.project_submissions s join public.projects p on p.id = s.project_id where p.kind = 'capstone' and s.status in ('submitted', 'under_review')),
      'oldest_waiting', (select min(submitted_at) from public.project_submissions where status in ('submitted', 'under_review'))),
    'certificates', jsonb_build_object(
      'active', (select count(*) from public.certificates where status = 'active'),
      'revoked', (select count(*) from public.certificates where status = 'revoked'),
      'superseded', (select count(*) from public.certificates where status = 'superseded')),
    'curriculum', (select jsonb_object_agg(t, jsonb_build_object('published', pub, 'draft', dr, 'archived', ar)) from (
        select 'paths' t, count(*) filter (where status = 'published') pub, count(*) filter (where status = 'draft') dr, count(*) filter (where status = 'archived') ar from public.learning_paths
        union all select 'courses', count(*) filter (where status = 'published'), count(*) filter (where status = 'draft'), count(*) filter (where status = 'archived') from public.courses
        union all select 'modules', count(*) filter (where status = 'published'), count(*) filter (where status = 'draft'), count(*) filter (where status = 'archived') from public.modules
        union all select 'lessons', count(*) filter (where status = 'published'), count(*) filter (where status = 'draft'), count(*) filter (where status = 'archived') from public.lessons
        union all select 'assessments', count(*) filter (where status = 'published'), count(*) filter (where status = 'draft'), count(*) filter (where status = 'archived') from public.assessments
        union all select 'challenges', count(*) filter (where status = 'published'), count(*) filter (where status = 'draft'), count(*) filter (where status = 'archived') from public.exercises where exercise_type = 'sql'
        union all select 'projects', count(*) filter (where status = 'published'), count(*) filter (where status = 'draft'), count(*) filter (where status = 'archived') from public.projects) c),
    'rewards', jsonb_build_object(
      'failed_events', (select count(*) from public.reward_events where status = 'failed'),
      'pending_events', (select count(*) from public.reward_events where status = 'pending'),
      'xp_awarded', (select coalesce(sum(amount), 0) from public.xp_transactions where transaction_type = 'award'),
      'adjustments', (select count(*) from public.xp_transactions where transaction_type = 'adjustment')),
    'generated_at', now()) into v;
  return v;
end;
$$;

-- Grants ---------------------------------------------------------------------------------------------------------
revoke execute on function public.require_admin_reason(text, integer) from public, anon, authenticated;
revoke execute on function public.admin_reorder(text, uuid[]) from public, anon;
revoke execute on function public.admin_correct_lesson_progress(uuid, uuid, text, text) from public, anon;
revoke execute on function public.admin_set_enrolment(uuid, uuid, text, text) from public, anon;
revoke execute on function public.admin_set_user_role(uuid, text, boolean, text) from public, anon;
revoke execute on function public.admin_award_achievement(uuid, uuid, text) from public, anon;
revoke execute on function public.admin_revoke_achievement(uuid, uuid, text) from public, anon;
revoke execute on function public.admin_report() from public, anon;
revoke execute on function public.admin_save_levels(jsonb) from public, anon;
grant execute on function public.admin_reorder(text, uuid[]) to authenticated;
grant execute on function public.admin_correct_lesson_progress(uuid, uuid, text, text) to authenticated;
grant execute on function public.admin_set_enrolment(uuid, uuid, text, text) to authenticated;
grant execute on function public.admin_set_user_role(uuid, text, boolean, text) to authenticated;
grant execute on function public.admin_award_achievement(uuid, uuid, text) to authenticated;
grant execute on function public.admin_revoke_achievement(uuid, uuid, text) to authenticated;
grant execute on function public.admin_report() to authenticated;
grant execute on function public.admin_save_levels(jsonb) to authenticated;
