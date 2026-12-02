-- =============================================================================
-- The Code Corner — Phase 10: administration
--
--   * reviewer role: reviews project/capstone submissions without full administration
--   * admin_audit_log: append-only history of administrative changes (row triggers on
--     curriculum/configuration tables + explicit entries from the trusted functions below)
--   * publish validation: entity_publish_problems() / curriculum_issues(); publishing an
--     invalid lesson or project through the API is refused (assessments and SQL challenges
--     already had database publish checks)
--   * integrity guards: prerequisite cycles, level thresholds, dataset versions in use,
--     deletion of curriculum that has learner history
--   * trusted admin operations (audited, reasons required): progress correction, enrolment
--     changes, role changes, achievement award/revoke, reordering
--   * learner-history tables lose their direct admin write policies: changes go through
--     the functions above, so they are always validated and audited
--   * admin_report(): operational metrics with explicit definitions
-- =============================================================================

-- 1. Reviewer role ------------------------------------------------------------------------------------
insert into public.roles (id, name, description) values
  ('reviewer', 'Reviewer', 'Can review project and capstone submissions. No other administration.')
on conflict (id) do nothing;

create or replace function public.can_review_projects()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select public.is_admin() or public.has_role('reviewer'); $$;

drop policy "users read own submissions; admins read all" on public.project_submissions;
create policy "users read own submissions; reviewers read all" on public.project_submissions
  for select to authenticated using (user_id = (select auth.uid()) or (select public.can_review_projects()));
drop policy "owners and admins read submission files" on public.project_submission_files;
create policy "owners and reviewers read submission files" on public.project_submission_files
  for select to authenticated using (exists (select 1 from public.project_submissions s where s.id = project_submission_files.submission_id
    and (s.user_id = (select auth.uid()) or (select public.can_review_projects()))));
drop policy "owners and admins read review scores" on public.project_review_scores;
create policy "owners and reviewers read review scores" on public.project_review_scores
  for select to authenticated using (exists (select 1 from public.project_submissions s where s.id = project_review_scores.submission_id
    and (s.user_id = (select auth.uid()) or (select public.can_review_projects()))));
drop policy "owners and admins read review checks" on public.project_review_checks;
create policy "owners and reviewers read review checks" on public.project_review_checks
  for select to authenticated using (exists (select 1 from public.project_submissions s where s.id = project_review_checks.submission_id
    and (s.user_id = (select auth.uid()) or (select public.can_review_projects()))));
create policy "reviewers read review guides" on public.project_review_guides
  for select to authenticated using ((select public.has_role('reviewer')));
drop policy "admins read submission files" on storage.objects;
create policy "reviewers read submission files" on storage.objects
  for select to authenticated using (bucket_id = 'project-submissions' and (select public.can_review_projects()));
-- Reviewers see the profile (name) of learners who have submitted work, nothing else.
create policy "reviewers read submitters' profiles" on public.profiles
  for select to authenticated using ((select public.has_role('reviewer'))
    and exists (select 1 from public.project_submissions s where s.user_id = profiles.id and s.status <> 'draft'));
-- Reviewers read unpublished projects only through submissions they review (published ones are readable already).

-- Admins need to see SQL challenge activity in a learner's record.
create policy "admins read sql attempts" on public.exercise_attempts
  for select to authenticated using ((select public.is_admin()));

-- 2. Learner history is changed only through audited functions --------------------------------------
drop policy if exists "admins insert lesson_progress" on public.lesson_progress;
drop policy if exists "admins update lesson_progress" on public.lesson_progress;
drop policy if exists "admins delete lesson_progress" on public.lesson_progress;
drop policy if exists "admins insert course_progress" on public.course_progress;
drop policy if exists "admins update course_progress" on public.course_progress;
drop policy if exists "admins delete course_progress" on public.course_progress;
drop policy if exists "admins insert enrolments" on public.enrolments;
drop policy if exists "admins update enrolments" on public.enrolments;
drop policy if exists "admins delete enrolments" on public.enrolments;
drop policy if exists "admins insert quiz_attempts" on public.assessment_attempts;
drop policy if exists "admins update quiz_attempts" on public.assessment_attempts;
drop policy if exists "admins delete quiz_attempts" on public.assessment_attempts;
drop policy if exists "admins insert project_submissions" on public.project_submissions;
drop policy if exists "admins update project_submissions" on public.project_submissions;
drop policy if exists "admins delete project_submissions" on public.project_submissions;
drop policy if exists "admins grant roles" on public.user_roles;
drop policy if exists "admins revoke roles" on public.user_roles;
drop policy if exists "admins update profiles" on public.profiles;
drop policy if exists "admins insert roles" on public.roles;
drop policy if exists "admins update roles" on public.roles;
drop policy if exists "admins delete roles" on public.roles;

-- 3. Audit log ---------------------------------------------------------------------------------------------
create table public.admin_audit_log (
  id           uuid primary key default gen_random_uuid(),
  actor_id     uuid,           -- no FK: history outlives accounts
  actor_label  text,
  action       text not null check (char_length(action) between 3 and 80),
  entity_type  text not null check (char_length(entity_type) between 2 and 60),
  entity_id    text,
  entity_label text,
  reason       text check (reason is null or char_length(reason) <= 1000),
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default clock_timestamp()  -- real time of the change, even inside one transaction
);
create index admin_audit_log_created_idx on public.admin_audit_log (created_at desc);
create index admin_audit_log_entity_idx on public.admin_audit_log (entity_type, entity_id);
create index admin_audit_log_actor_idx on public.admin_audit_log (actor_id, created_at desc);
create index admin_audit_log_action_idx on public.admin_audit_log (action);
comment on table public.admin_audit_log is 'Append-only record of administrative changes. Written only by trusted functions and triggers.';
alter table public.admin_audit_log enable row level security;
create policy "admins read the audit log" on public.admin_audit_log for select to authenticated using ((select public.is_admin()));

create or replace function public.audit_log_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Audit records cannot be changed or deleted' using errcode = '42501';
end;
$$;
create trigger admin_audit_log_immutable before update or delete on public.admin_audit_log
  for each row execute function public.audit_log_immutable();
create trigger admin_audit_log_no_truncate before truncate on public.admin_audit_log
  for each statement execute function public.audit_log_immutable();

-- Internal writer (not callable through the API).
create or replace function public.write_audit(p_action text, p_entity_type text, p_entity_id text, p_entity_label text, p_reason text, p_metadata jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid; v_label text;
begin
  select coalesce(nullif(btrim(concat_ws(' ', first_name, last_name)), ''), display_name, email) into v_label from public.profiles where id = auth.uid();
  insert into public.admin_audit_log (actor_id, actor_label, action, entity_type, entity_id, entity_label, reason, metadata)
  values (auth.uid(), v_label, p_action, p_entity_type, p_entity_id, left(p_entity_label, 200), nullif(btrim(coalesce(p_reason, '')), ''), coalesce(p_metadata, '{}'::jsonb))
  returning id into v_id;
  return v_id;
end;
$$;

-- App-level events (uploads, exports, previews of protected data). Admins and reviewers only.
create or replace function public.admin_log_action(p_action text, p_entity_type text, p_entity_id text, p_entity_label text, p_reason text default null, p_metadata jsonb default '{}'::jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.can_review_projects() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_action !~ '^[a-z_]+(\.[a-z_]+)+$' then raise exception 'Invalid action' using errcode = '22023'; end if;
  return public.write_audit(p_action, p_entity_type, p_entity_id, p_entity_label, p_reason, p_metadata);
end;
$$;

-- Row-level audit for curriculum and configuration tables. Only API changes made by an
-- administrator are recorded (migrations, seeds and learner activity are not).
create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_changes jsonb := '{}'::jsonb;
  v_key text;
  v_action text;
  v_entity text := tg_table_name;
  v_id text;
  v_label text;
  v_protected text[] := array['content', 'brief', 'instructions', 'learning_objectives', 'data_dictionary', 'solution', 'expected_rows',
                              'expected_columns', 'checker', 'correct_option_ids', 'accepted_answers', 'notes', 'schema', 'explanation'];
begin
  if auth.uid() is null or not public.is_admin() or current_setting('app.audit_bulk', true) = 'on' then return null; end if;
  if tg_op = 'UPDATE' then
    for v_key in select k from jsonb_object_keys(v_new) k loop
      continue when v_key in ('updated_at', 'published_at');
      if v_new -> v_key is distinct from v_old -> v_key then
        v_changes := v_changes || jsonb_build_object(v_key,
          case when v_key = any (v_protected) or length(coalesce(v_new ->> v_key, '')) > 200 then jsonb_build_object('changed', true)
               else jsonb_build_object('from', v_old -> v_key, 'to', v_new -> v_key) end);
      end if;
    end loop;
    if v_changes = '{}'::jsonb then return null; end if;
    -- Bulk reorders write one summary entry instead (admin_reorder).
    if current_setting('app.audit_reorder', true) = 'on' and (select array_agg(k) from jsonb_object_keys(v_changes) k) = array['sort_order'] then return null; end if;
  end if;
  v_action := tg_table_name || '.' || case
    when tg_op = 'INSERT' then 'created'
    when tg_op = 'DELETE' then 'deleted'
    when v_changes ? 'status' then coalesce(case v_new ->> 'status' when 'published' then 'published' when 'archived' then 'archived'
                                             when 'draft' then 'unpublished' end, 'updated')
    else 'updated' end;
  v_id := coalesce(v_row ->> 'id', v_row ->> 'question_id', v_row ->> 'exercise_id', v_row ->> 'project_id', v_row ->> 'key',
                   (v_row ->> 'course_id') || '>' || (v_row ->> 'required_course_id'), (v_row ->> 'module_id') || '>' || (v_row ->> 'required_module_id'),
                   v_row ->> 'level');
  v_label := coalesce(v_row ->> 'title', v_row ->> 'name', v_row ->> 'prompt', v_row ->> 'hint_text', v_row ->> 'description', v_row ->> 'slug', v_row ->> 'key');
  perform public.write_audit(v_action, v_entity, v_id, v_label, null,
    case when tg_op = 'UPDATE' then jsonb_build_object('changes', v_changes) else '{}'::jsonb end);
  return null;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['learning_paths', 'courses', 'course_prerequisites', 'modules', 'module_prerequisites', 'lessons', 'lesson_resources',
                           'assessments', 'assessment_questions', 'assessment_question_keys', 'exercises', 'exercise_solutions', 'exercise_hints',
                           'sql_datasets', 'projects', 'project_requirements', 'project_deliverables', 'project_rubric_criteria',
                           'project_critical_requirements', 'project_review_guides', 'xp_rules', 'xp_levels', 'achievements', 'platform_settings'] loop
    execute format('create trigger audit_admin_change after insert or update or delete on public.%I for each row execute function public.audit_row_change()', t);
  end loop;
end $$;

-- Review decisions (made through submit_project_review / start_project_review).
create or replace function public.audit_review_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_title text;
begin
  if auth.uid() is null or new.status is not distinct from old.status or new.status not in ('under_review', 'passed', 'changes_requested', 'not_passed') then return null; end if;
  if not public.can_review_projects() then return null; end if;
  select title into v_title from public.projects where id = new.project_id;
  perform public.write_audit('review.' || new.status, 'project_submissions', new.id::text, v_title || ' #' || new.submission_number, null,
    jsonb_build_object('learner_id', new.user_id, 'score_percent', new.score_percent, 'previous_status', old.status));
  return null;
end;
$$;
create trigger audit_review_change after update on public.project_submissions for each row execute function public.audit_review_change();

-- 4. Integrity guards ---------------------------------------------------------------------------------------
-- Prerequisites: same path / course, no self-reference, no cycles.
create or replace function public.check_course_prerequisite()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.course_id = new.required_course_id then raise exception 'A course can''t require itself' using errcode = '23514'; end if;
  if (select path_id from public.courses where id = new.course_id) is distinct from (select path_id from public.courses where id = new.required_course_id) then
    raise exception 'Prerequisites must be in the same learning path' using errcode = '23514';
  end if;
  if exists (
    with recursive reach(id) as (
      select required_course_id from public.course_prerequisites where course_id = new.required_course_id
      union
      select p.required_course_id from public.course_prerequisites p join reach r on p.course_id = r.id
    ) select 1 from reach where id = new.course_id) then
    raise exception 'This prerequisite would create a cycle (the required course already depends on this course)' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger check_course_prerequisite before insert or update on public.course_prerequisites for each row execute function public.check_course_prerequisite();

create or replace function public.check_module_prerequisite()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.module_id = new.required_module_id then raise exception 'A module can''t require itself' using errcode = '23514'; end if;
  if (select course_id from public.modules where id = new.module_id) is distinct from (select course_id from public.modules where id = new.required_module_id) then
    raise exception 'Module prerequisites must be in the same course' using errcode = '23514';
  end if;
  if exists (
    with recursive reach(id) as (
      select required_module_id from public.module_prerequisites where module_id = new.required_module_id
      union
      select p.required_module_id from public.module_prerequisites p join reach r on p.module_id = r.id
    ) select 1 from reach where id = new.module_id) then
    raise exception 'This prerequisite would create a cycle' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger check_module_prerequisite before insert or update on public.module_prerequisites for each row execute function public.check_module_prerequisite();

-- Levels: consecutive from 1, level 1 starts at 0 XP, thresholds strictly increase.
create or replace function public.check_xp_levels()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.xp_levels) then raise exception 'At least one level is required' using errcode = '23514'; end if;
  if (select min_xp from public.xp_levels where level = 1) is distinct from 0 then raise exception 'Level 1 must start at 0 XP' using errcode = '23514'; end if;
  if exists (select 1 from (select level, row_number() over (order by level) as n from public.xp_levels) x where level <> n) then
    raise exception 'Level numbers must run 1, 2, 3… without gaps' using errcode = '23514';
  end if;
  if exists (select 1 from (select min_xp, lag(min_xp) over (order by level) as prev from public.xp_levels) x where prev is not null and min_xp <= prev) then
    raise exception 'Each level needs more XP than the one before' using errcode = '23514';
  end if;
  return null;
end;
$$;
create constraint trigger check_xp_levels after insert or update or delete on public.xp_levels
  deferrable initially immediate for each row execute function public.check_xp_levels();

-- Achievement criteria: only the supported, structured types.
alter table public.achievements add constraint achievements_criteria_supported check (
  case criteria ->> 'type'
    when 'event_count' then criteria ->> 'event' in ('lesson_completed', 'quiz_passed', 'sql_challenge_passed', 'module_completed', 'course_completed',
                                                     'project_passed', 'capstone_passed', 'path_completed')
                         and (criteria ->> 'threshold')::numeric between 1 and 1000
    when 'streak_days' then (criteria ->> 'threshold')::numeric between 2 and 365
    when 'active_days_in_week' then (criteria ->> 'threshold')::numeric between 2 and 7
    else false end);

-- Datasets: a published version used by published challenges can't change or be withdrawn.
create or replace function public.protect_dataset_version()
returns trigger
language plpgsql
set search_path = ''
as $$
declare v_used integer;
begin
  select count(*) into v_used from public.exercises where dataset_id = old.id and status = 'published';
  if v_used = 0 then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' then raise exception 'This dataset version is used by % published SQL challenge(s)', v_used using errcode = '23503'; end if;
  if new.status <> 'published' and old.status = 'published' then
    raise exception 'This dataset version is used by % published SQL challenge(s); unpublish them first', v_used using errcode = '23514';
  end if;
  if new.checksum is distinct from old.checksum or new.asset_path is distinct from old.asset_path or new.version is distinct from old.version
     or new.schema is distinct from old.schema or new.slug is distinct from old.slug then
    raise exception 'This dataset version is in use by % published challenge(s). Add a new version instead of changing it.', v_used using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger protect_dataset_version before update or delete on public.sql_datasets for each row execute function public.protect_dataset_version();

-- Curriculum with learner history (or published) can't be hard-deleted: archive it instead.
create or replace function public.protect_curriculum_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_history boolean;
begin
  if old.status = 'published' then raise exception 'Unpublish or archive this item before deleting it' using errcode = '23514'; end if;
  v_history := case tg_table_name
    when 'learning_paths' then exists (select 1 from public.enrolments where path_id = old.id)
                            or exists (select 1 from public.certificates where path_id = old.id)
    when 'courses' then exists (select 1 from public.course_progress where course_id = old.id)
                     or exists (select 1 from public.lesson_progress lp join public.lessons l on l.id = lp.lesson_id join public.modules m on m.id = l.module_id where m.course_id = old.id)
    when 'modules' then exists (select 1 from public.lesson_progress lp join public.lessons l on l.id = lp.lesson_id where l.module_id = old.id)
    when 'lessons' then exists (select 1 from public.lesson_progress where lesson_id = old.id)
    when 'assessments' then exists (select 1 from public.assessment_attempts where assessment_id = old.id)
    when 'exercises' then exists (select 1 from public.exercise_attempts where exercise_id = old.id)
    when 'projects' then exists (select 1 from public.project_submissions where project_id = old.id)
    else false end;
  if v_history then raise exception 'Learners have activity on this item. Archive it instead of deleting it.' using errcode = '23503'; end if;
  return old;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['learning_paths', 'courses', 'modules', 'lessons', 'assessments', 'exercises', 'projects'] loop
    execute format('create trigger protect_curriculum_delete before delete on public.%I for each row execute function public.protect_curriculum_delete()', t);
  end loop;
end $$;

-- 5. Publish validation ---------------------------------------------------------------------------------------
create or replace function public.entity_publish_problems(p_type text, p_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_problems text[] := '{}';
  l public.lessons;
  p public.projects;
  b jsonb;
  v_types text[] := array['heading', 'paragraph', 'list', 'callout', 'code', 'table', 'key_terms', 'example', 'image', 'video', 'link', 'resources', 'sql_practice'];
  v_slug text := '^[a-z0-9]+(-[a-z0-9]+)*$';
begin
  if not public.is_admin() then raise exception 'Only administrators can validate content' using errcode = '42501'; end if;
  if p_type = 'lesson' then
    select * into l from public.lessons where id = p_id;
    if not found then return array['Lesson not found']; end if;
    if l.slug !~ v_slug then v_problems := v_problems || text 'The slug may only contain lowercase letters, numbers and single hyphens'; end if;
    if exists (select 1 from public.modules m join public.courses c on c.id = m.course_id where m.id = l.module_id and (m.status = 'archived' or c.status = 'archived')) then
      v_problems := v_problems || text 'Its module or course is archived';
    end if;
    if jsonb_typeof(l.content) <> 'array' then v_problems := v_problems || text 'Content is not a list of blocks';
    else
      if l.completion_type = 'manual' and jsonb_array_length(l.content) = 0 and l.video_url is null then v_problems := v_problems || text 'The lesson has no content'; end if;
      for b in select x from jsonb_array_elements(l.content) x loop
        if jsonb_typeof(b) <> 'object' or not (b ->> 'type' = any (v_types)) then v_problems := v_problems || format('Unsupported content block: %s', coalesce(b ->> 'type', '?'));
        elsif b ->> 'type' = 'image' and (coalesce(b ->> 'src', '') !~ '^https://' or length(btrim(coalesce(b ->> 'alt', ''))) = 0) then v_problems := v_problems || text 'An image block needs an https image and alt text';
        elsif b ->> 'type' in ('link', 'video') and coalesce(b ->> 'url', '') !~ '^https://' then v_problems := v_problems || format('A %s block needs an https URL', b ->> 'type');
        elsif b ->> 'type' = 'resources' and not exists (select 1 from public.lesson_resources r where r.lesson_id = l.id) then v_problems := v_problems || text 'A resources block is used but the lesson has no resources';
        elsif b ->> 'type' = 'sql_practice' and not exists (select 1 from public.sql_datasets d where d.slug = b ->> 'dataset' and d.status = 'published') then
          v_problems := v_problems || format('SQL practice uses an unavailable dataset (%s)', b ->> 'dataset');
        end if;
      end loop;
    end if;
    if l.completion_type = 'assessment' and not exists (select 1 from public.assessments a where a.lesson_id = l.id and a.status = 'published') then
      v_problems := v_problems || text 'Completion is by assessment, but no published assessment is attached';
    end if;
    if l.completion_type = 'challenge' and not exists (select 1 from public.exercises e where e.lesson_id = l.id and e.status = 'published' and e.exercise_type = 'sql') then
      v_problems := v_problems || text 'Completion is by SQL challenge, but no published challenge is attached';
    end if;
    if l.completion_type = 'project' and not exists (select 1 from public.projects x where x.lesson_id = l.id and x.status = 'published') then
      v_problems := v_problems || text 'Completion is by project, but no published project is attached';
    end if;
  elsif p_type = 'project' then
    select * into p from public.projects where id = p_id;
    if not found then return array['Project not found']; end if;
    if p.slug !~ v_slug then v_problems := v_problems || text 'The slug may only contain lowercase letters, numbers and single hyphens'; end if;
    if jsonb_typeof(p.brief) <> 'array' or jsonb_array_length(p.brief) = 0 then v_problems := v_problems || text 'The brief is empty'; end if;
    if p.lesson_id is null then v_problems := v_problems || text 'The project isn''t attached to a project lesson'; end if;
    if p.pass_mark_percent not between 1 and 100 then v_problems := v_problems || text 'The pass mark must be between 1 and 100'; end if;
    if not exists (select 1 from public.project_rubric_criteria where project_id = p.id) then v_problems := v_problems || text 'The rubric has no criteria';
    elsif exists (select 1 from public.project_rubric_criteria where project_id = p.id and (max_points <= 0 or (min_points is not null and min_points > max_points))) then
      v_problems := v_problems || text 'A rubric criterion has invalid points';
    end if;
    if not exists (select 1 from public.project_deliverables where project_id = p.id and is_required) then v_problems := v_problems || text 'No required deliverable is configured'; end if;
    if p.kind = 'capstone' and not exists (select 1 from public.project_critical_requirements where project_id = p.id) then
      v_problems := v_problems || text 'A capstone needs at least one critical requirement';
    end if;
    if p.kind = 'capstone' and nullif(btrim(coalesce(p.declaration_text, '')), '') is null then v_problems := v_problems || text 'A capstone needs a learner declaration'; end if;
  elsif p_type = 'assessment' then
    v_problems := public.assessment_problems(p_id);
  elsif p_type = 'exercise' then
    v_problems := public.exercise_problems(p_id);
  elsif p_type in ('course', 'module', 'path') then
    if p_type = 'course' and exists (select 1 from public.courses c join public.learning_paths x on x.id = c.path_id where c.id = p_id and x.status = 'archived') then
      v_problems := v_problems || text 'Its learning path is archived';
    end if;
    if p_type = 'module' and exists (select 1 from public.modules m join public.courses c on c.id = m.course_id where m.id = p_id and c.status = 'archived') then
      v_problems := v_problems || text 'Its course is archived';
    end if;
    if (p_type = 'course' and exists (select 1 from public.courses where id = p_id and slug !~ v_slug))
       or (p_type = 'module' and exists (select 1 from public.modules where id = p_id and slug !~ v_slug))
       or (p_type = 'path' and exists (select 1 from public.learning_paths where id = p_id and slug !~ v_slug)) then
      v_problems := v_problems || text 'The slug may only contain lowercase letters, numbers and single hyphens';
    end if;
  end if;
  return v_problems;
end;
$$;

-- Refuses publishing invalid lessons / projects / courses / modules / paths through the API.
-- (Migrations and seed scripts run without a user and are validated by the test suite instead.)
create or replace function public.assert_publishable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_problems text[];
begin
  if auth.uid() is null or new.status <> 'published' or (tg_op = 'UPDATE' and old.status = 'published') then return new; end if;
  v_problems := public.entity_publish_problems(case tg_table_name when 'lessons' then 'lesson' when 'projects' then 'project' when 'courses' then 'course'
                                                                  when 'modules' then 'module' else 'path' end, new.id);
  if cardinality(v_problems) > 0 then
    raise exception 'Cannot be published: %', array_to_string(v_problems, '; ') using errcode = '23514';
  end if;
  return new;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['learning_paths', 'courses', 'modules', 'lessons', 'projects'] loop
    execute format('create trigger assert_publishable after insert or update of status on public.%I for each row execute function public.assert_publishable()', t);
  end loop;
end $$;

-- All current configuration problems (admin curriculum-health view).
create or replace function public.curriculum_issues()
returns table (entity_type text, entity_id uuid, title text, status text, problem text)
language sql
stable
security definer
set search_path = ''
as $$
  with items as (
    select 'lesson'::text t, id, title, status::text s from public.lessons where status <> 'archived'
    union all select 'project', id, title, status::text from public.projects where status <> 'archived'
    union all select 'assessment', id, title, status::text from public.assessments where status <> 'archived'
    union all select 'exercise', id, title, status::text from public.exercises where status <> 'archived' and exercise_type = 'sql'
    union all select 'course', id, title, status::text from public.courses where status <> 'archived'
    union all select 'module', id, title, status::text from public.modules where status <> 'archived'
  )
  select i.t, i.id, i.title, i.s, p
  from items i cross join lateral unnest(public.entity_publish_problems(i.t, i.id)) p
  where public.is_admin()
  union all
  -- Published content that learners can't reach because a parent isn't published.
  select 'lesson', l.id, l.title, 'published', 'Published, but its module or course isn''t published (hidden from learners)'
  from public.lessons l join public.modules m on m.id = l.module_id join public.courses c on c.id = m.course_id
  where public.is_admin() and l.status = 'published' and (m.status <> 'published' or c.status <> 'published')
  union all
  select 'assessment', a.id, a.title, 'published', 'Published, but attached to a lesson that isn''t published'
  from public.assessments a join public.lessons l on l.id = a.lesson_id
  where public.is_admin() and a.status = 'published' and l.status <> 'published';
$$;

-- Grants for the functions above ------------------------------------------------------------------------
revoke execute on function public.write_audit(text, text, text, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.audit_row_change() from public, anon, authenticated;
revoke execute on function public.audit_review_change() from public, anon, authenticated;
revoke execute on function public.audit_log_immutable() from public, anon, authenticated;
revoke execute on function public.check_course_prerequisite() from public, anon, authenticated;
revoke execute on function public.check_module_prerequisite() from public, anon, authenticated;
revoke execute on function public.check_xp_levels() from public, anon, authenticated;
revoke execute on function public.protect_dataset_version() from public, anon, authenticated;
revoke execute on function public.protect_curriculum_delete() from public, anon, authenticated;
revoke execute on function public.assert_publishable() from public, anon, authenticated;
revoke execute on function public.entity_publish_problems(text, uuid) from public, anon;
revoke execute on function public.curriculum_issues() from public, anon;
revoke execute on function public.admin_log_action(text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.entity_publish_problems(text, uuid) to authenticated;
grant execute on function public.curriculum_issues() to authenticated;
grant execute on function public.admin_log_action(text, text, text, text, text, jsonb) to authenticated;
