-- =============================================================================
-- The Code Corner — Phase 4: course, module & lesson engine
--
-- 1. Lesson types: 'article' becomes 'reading'; adds practical, resource, mixed.
--    (video, exercise, quiz, project already exist for future engines.)
-- 2. lessons.completion_type: how a lesson is completed. Phase 4 lessons use 'manual'
--    (the learner marks them complete). 'assessment', 'challenge' and 'project' are
--    reserved for later phases and can't be completed through complete_lesson().
-- 3. lesson_resources: format, MIME type and file size metadata.
-- 4. can_access_lesson(): one access rule (visible + enrolled + unlocked, admins bypass)
--    used by the lesson functions and by the storage policy for resource downloads.
-- 5. Resource files can only be downloaded by learners who can access the lesson
--    (previously any signed-in user could read any file in the bucket).
-- 6. start_lesson(): never duplicates progress, keeps started_at, and only refreshes
--    last_viewed_at at most once a minute (no write on every re-render).
-- 7. complete_lesson(): idempotent completion with derived module/course/path progress.
--    It no longer awards XP, streaks or achievements: those belong to a later phase. The
--    award functions remain in the database for that phase.
-- 8. Learner progress blocks hard deletion of lessons: archive/unpublish instead.
-- =============================================================================

-- 1. Lesson types -------------------------------------------------------------------
alter type public.lesson_type rename value 'article' to 'reading';
alter type public.lesson_type add value if not exists 'practical';
alter type public.lesson_type add value if not exists 'resource';
alter type public.lesson_type add value if not exists 'mixed';

-- 2. Completion strategy --------------------------------------------------------------
create type public.completion_type as enum ('manual', 'assessment', 'challenge', 'project');
alter table public.lessons
  add column completion_type public.completion_type not null default 'manual';
comment on column public.lessons.completion_type is
  'How the lesson is completed: manual (learner marks it complete). assessment/challenge/project are completed by their own engines in later phases.';

-- 3. Resource metadata ------------------------------------------------------------------
alter table public.lesson_resources
  add column resource_format text not null default 'other'
    check (resource_format in ('pdf', 'spreadsheet', 'csv', 'dataset', 'document', 'image', 'link', 'other')),
  add column mime_type text check (mime_type is null or mime_type ~ '^[a-z]+/[a-z0-9.+-]+$'),
  add column file_size_bytes bigint check (file_size_bytes is null or file_size_bytes >= 0);

-- 4. Single access rule ----------------------------------------------------------------------
create or replace function public.can_access_lesson(p_user_id uuid, p_lesson_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_user_id is null then false
    -- Callers may only ask about themselves (admins may ask about anyone).
    when p_user_id is distinct from auth.uid() and not public.is_admin() then false
    when exists (select 1 from public.user_roles where user_id = p_user_id and role_id = 'admin')
      then exists (select 1 from public.lessons where id = p_lesson_id)
    else public.is_lesson_visible(p_lesson_id)
      and exists (
        select 1
        from public.lessons l
        join public.modules m on m.id = l.module_id
        join public.courses c on c.id = m.course_id
        join public.enrolments e on e.path_id = c.path_id
        where l.id = p_lesson_id and e.user_id = p_user_id and e.status <> 'withdrawn')
      and public.is_module_unlocked(p_user_id, (select module_id from public.lessons where id = p_lesson_id))
  end;
$$;
revoke execute on function public.can_access_lesson(uuid, uuid) from public, anon;
grant execute on function public.can_access_lesson(uuid, uuid) to authenticated;

-- 5. Resource downloads require lesson access ----------------------------------------------------
drop policy "signed-in users read learning resources" on storage.objects;
create policy "learners download resources of lessons they can access" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'learning-resources'
    and exists (
      select 1 from public.lesson_resources r
      where r.storage_path = name
        and public.can_access_lesson((select auth.uid()), r.lesson_id)));
create index if not exists lesson_resources_storage_path_idx on public.lesson_resources (storage_path);

-- 6. start_lesson: idempotent, throttled ------------------------------------------------------------
create or replace function public.start_lesson(p_lesson_id uuid)
returns public.progress_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user   uuid := auth.uid();
  v_info   record;
  v_status public.progress_status;
begin
  select * into v_info from public.assert_can_study_lesson(v_user, p_lesson_id);

  -- First visit creates the row (started_at = now). Later visits keep started_at and
  -- completion, and refresh last_viewed_at at most once per minute.
  insert into public.lesson_progress as lp (user_id, lesson_id, status)
  values (v_user, p_lesson_id, 'in_progress')
  on conflict (user_id, lesson_id) do update set last_viewed_at = now()
    where lp.last_viewed_at < now() - interval '1 minute';

  insert into public.course_progress (user_id, course_id, status, started_at)
  values (v_user, v_info.course_id, 'in_progress', now())
  on conflict (user_id, course_id) do nothing;

  select status into v_status from public.lesson_progress where user_id = v_user and lesson_id = p_lesson_id;
  return v_status;
end;
$$;

-- 7. complete_lesson: idempotent, manual lessons only, no XP ---------------------------------------
create or replace function public.complete_lesson(p_lesson_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user         uuid := auth.uid();
  v_info         record;
  v_lesson       public.lessons;
  v_was_complete boolean;
  v_course       public.course_progress;
  v_module_done  boolean;
  v_path_done    boolean;
begin
  select * into v_info from public.assert_can_study_lesson(v_user, p_lesson_id);
  select * into v_lesson from public.lessons where id = p_lesson_id;

  if v_lesson.completion_type <> 'manual' then
    raise exception 'This lesson is completed by finishing its activity' using errcode = '42501';
  end if;
  if jsonb_array_length(v_lesson.content) = 0 then
    raise exception 'This lesson has no content yet' using errcode = '42501';
  end if;

  -- Serialise concurrent completions of the same lesson by the same learner.
  perform pg_advisory_xact_lock(hashtextextended(v_user::text || ':' || p_lesson_id::text, 0));

  select coalesce(bool_or(status = 'completed'), false) into v_was_complete
  from public.lesson_progress where user_id = v_user and lesson_id = p_lesson_id;

  insert into public.lesson_progress as lp (user_id, lesson_id, status, completed_at)
  values (v_user, p_lesson_id, 'completed', now())
  on conflict (user_id, lesson_id) do update set
    status = 'completed',
    completed_at = coalesce(lp.completed_at, now()),  -- the original completion time is kept
    last_viewed_at = now();

  v_course := public.recalculate_course_progress(v_user, v_info.course_id);
  v_module_done := public.is_module_completed(v_user, v_info.module_id);
  select status = 'completed' into v_path_done from public.enrolments where user_id = v_user and path_id = v_info.path_id;

  return jsonb_build_object(
    'already_completed', v_was_complete,
    'module_completed', v_module_done,
    'course_completed', v_course.status = 'completed',
    'course_percent', v_course.percent_complete,
    'path_completed', coalesce(v_path_done, false)
  );
end;
$$;

-- 8. Progress protects lessons from hard deletion --------------------------------------------------
alter table public.lesson_progress drop constraint lesson_progress_lesson_id_fkey;
alter table public.lesson_progress
  add constraint lesson_progress_lesson_id_fkey foreign key (lesson_id)
  references public.lessons (id) on delete restrict;
comment on constraint lesson_progress_lesson_id_fkey on public.lesson_progress is
  'Lessons with learner progress cannot be deleted; archive or unpublish them instead.';
