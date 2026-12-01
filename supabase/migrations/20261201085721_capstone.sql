-- =============================================================================
-- The Code Corner — Phase 8: Data Analyst capstone
--
-- The capstone is an ordinary project (Phase 7 engine). This migration adds generic,
-- configuration-driven features any project can use; nothing here is capstone-specific:
--   projects                     + estimated_hours_max, dataset_version, declaration_text,
--                                  recommendations prompt / required / minimum length
--   project_submissions          + recommendations, dataset_version, declaration snapshot
--   project_critical_requirements  reviewer-confirmed conditions that block a pass whatever the score
--   project_review_checks        what the reviewer confirmed for each critical requirement
--   project_file_types           + content_kind ('text' files such as .sql have no binary signature)
-- Workflow functions are replaced to support them (new signatures: save_project_draft,
-- submit_project, submit_project_review). A learner can hold at most one passed submission per
-- project, so a retried or repeated pass can never record a second completion.
-- =============================================================================

-- 1. Projects --------------------------------------------------------------------------------------
alter table public.projects
  add column estimated_hours_max integer check (estimated_hours_max is null or estimated_hours_max > 0),
  add column dataset_version text check (dataset_version is null or dataset_version ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  add column declaration_text text check (declaration_text is null or char_length(declaration_text) between 10 and 1000),
  add column recommendations_prompt text,
  add column recommendations_required boolean not null default false,
  add column recommendations_min_chars integer not null default 0 check (recommendations_min_chars between 0 and 5000),
  add constraint projects_hours_range check (estimated_hours_max is null or estimated_hours is null or estimated_hours_max >= estimated_hours);
comment on column public.projects.dataset_version is 'Version of the project dataset. Copied onto each submission when its draft starts.';
comment on column public.projects.declaration_text is 'If set, learners must accept this declaration to submit; the text is stored with each submission.';

-- 2. Submissions -------------------------------------------------------------------------------------
alter table public.project_submissions
  add column recommendations text check (recommendations is null or char_length(recommendations) <= 5000),
  add column dataset_version text,
  add column declaration_text text,
  add column declaration_accepted_at timestamptz;
create unique index project_submissions_one_pass on public.project_submissions (user_id, project_id) where status = 'passed';

-- 3. Critical requirements -------------------------------------------------------------------------------
create table public.project_critical_requirements (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 300),
  description text,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (project_id, title)
);
create index project_critical_requirements_project_idx on public.project_critical_requirements (project_id, sort_order);
create trigger set_updated_at before update on public.project_critical_requirements for each row execute function public.set_updated_at();

create table public.project_review_checks (
  id                uuid primary key default gen_random_uuid(),
  submission_id     uuid not null references public.project_submissions (id) on delete cascade,
  requirement_id    uuid references public.project_critical_requirements (id) on delete set null,
  requirement_title text not null,
  met               boolean not null,
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now(),
  unique (submission_id, requirement_id)
);
create index project_review_checks_requirement_idx on public.project_review_checks (requirement_id);

alter table public.project_critical_requirements enable row level security;
alter table public.project_review_checks enable row level security;
create policy "read critical requirements of readable projects" on public.project_critical_requirements
  for select to authenticated using (exists (select 1 from public.projects p where p.id = project_id));
create policy "admins insert project_critical_requirements" on public.project_critical_requirements
  for insert to authenticated with check ((select public.is_admin()));
create policy "admins update project_critical_requirements" on public.project_critical_requirements
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admins delete project_critical_requirements" on public.project_critical_requirements
  for delete to authenticated using ((select public.is_admin()));
create policy "owners and admins read review checks" on public.project_review_checks
  for select to authenticated
  using (exists (select 1 from public.project_submissions s where s.id = submission_id
                 and (s.user_id = (select auth.uid()) or (select public.is_admin()))));

-- 4. Text file types (.sql) ----------------------------------------------------------------------------
alter table public.project_file_types
  add column content_kind text not null default 'binary' check (content_kind in ('binary', 'text')),
  alter column magic_hex drop not null,
  add constraint project_file_types_signature check (content_kind = 'text' or magic_hex is not null);
comment on column public.project_file_types.content_kind is
  'binary: checked against magic_hex. text: checked to be UTF-8 text without NUL bytes. Never executed.';
insert into public.project_file_types (extension, mime_type, magic_hex, description, content_kind)
values ('sql', 'text/plain', null, 'SQL script (plain text)', 'text');
update storage.buckets
   set allowed_mime_types = array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                                  'application/octet-stream', 'application/pdf', 'image/png', 'image/jpeg', 'text/plain']
 where id = 'project-submissions';

-- 5. Workflow functions -------------------------------------------------------------------------------------
create or replace function public.start_project_draft(p_project_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user  uuid := auth.uid();
  v_p     public.projects;
  v_draft uuid;
  v_prev  public.project_submissions;
begin
  v_p := public.assert_can_work_on_project(v_user, p_project_id);
  perform pg_advisory_xact_lock(hashtextextended('project:' || v_user::text || ':' || p_project_id::text, 0));
  select id into v_draft from public.project_submissions where user_id = v_user and project_id = p_project_id and status = 'draft';
  if found then return v_draft; end if;

  if exists (select 1 from public.project_submissions where user_id = v_user and project_id = p_project_id and status = 'passed') then
    raise exception 'You have already passed this project' using errcode = '42501';
  end if;
  if exists (select 1 from public.project_submissions where user_id = v_user and project_id = p_project_id and status in ('submitted', 'under_review')) then
    raise exception 'Your submission is waiting for review' using errcode = '42501';
  end if;
  if v_p.max_submissions is not null and (select count(*) from public.project_submissions
       where user_id = v_user and project_id = p_project_id and submission_number is not null) >= v_p.max_submissions then
    raise exception 'You have used all % submissions for this project', v_p.max_submissions using errcode = '42501';
  end if;

  -- A resubmission starts from the previous version's written answers (files are uploaded again).
  select * into v_prev from public.project_submissions
  where user_id = v_user and project_id = p_project_id and submission_number is not null
  order by submission_number desc limit 1;
  insert into public.project_submissions (project_id, user_id, status, notes, insight_summary, recommendations, dataset_version)
  values (p_project_id, v_user, 'draft', v_prev.notes, v_prev.insight_summary, v_prev.recommendations, v_p.dataset_version)
  returning id into v_draft;
  return v_draft;
end;
$$;

drop function public.save_project_draft(uuid, text, text);
create function public.save_project_draft(p_submission_id uuid, p_notes text, p_insight_summary text, p_recommendations text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.own_draft(auth.uid(), p_submission_id);
  update public.project_submissions
     set notes = nullif(btrim(coalesce(p_notes, '')), ''),
         insight_summary = nullif(btrim(coalesce(p_insight_summary, '')), ''),
         recommendations = nullif(btrim(coalesce(p_recommendations, '')), '')
   where id = p_submission_id;
end;
$$;

-- Final submission. Idempotent: submitting an already submitted version returns it unchanged.
drop function public.submit_project(uuid);
create function public.submit_project(p_submission_id uuid, p_declaration boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user    uuid := auth.uid();
  v_s       public.project_submissions;
  v_p       public.projects;
  v_missing text;
  v_number  integer;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v_s from public.project_submissions where id = p_submission_id for update;
  if not found or v_s.user_id <> v_user then raise exception 'Submission not found' using errcode = 'P0002'; end if;
  if v_s.status <> 'draft' then
    return jsonb_build_object('submission_id', v_s.id, 'submission_number', v_s.submission_number, 'status', v_s.status, 'already_submitted', true);
  end if;
  v_p := public.assert_can_work_on_project(v_user, v_s.project_id);
  perform pg_advisory_xact_lock(hashtextextended('project:' || v_user::text || ':' || v_s.project_id::text, 0));

  if exists (select 1 from public.project_submission_files where submission_id = p_submission_id and upload_status = 'pending') then
    raise exception 'A file is still uploading or failed to upload. Retry or remove it before submitting' using errcode = '22023';
  end if;
  select string_agg(d.title, ', ' order by d.sort_order) into v_missing
  from public.project_deliverables d
  where d.project_id = v_s.project_id and d.is_required
    and not exists (select 1 from public.project_submission_files f where f.submission_id = p_submission_id and f.deliverable_id = d.id and f.upload_status = 'uploaded');
  if v_missing is not null then
    raise exception 'Upload the required file(s) first: %', v_missing using errcode = '22023';
  end if;
  if v_p.insight_required and char_length(coalesce(v_s.insight_summary, '')) < greatest(v_p.insight_min_chars, 1) then
    raise exception 'Add your insight summary (at least % characters) before submitting', greatest(v_p.insight_min_chars, 1) using errcode = '22023';
  end if;
  if v_p.recommendations_required and char_length(coalesce(v_s.recommendations, '')) < greatest(v_p.recommendations_min_chars, 1) then
    raise exception 'Add your recommendations (at least % characters) before submitting', greatest(v_p.recommendations_min_chars, 1) using errcode = '22023';
  end if;
  if v_p.declaration_text is not null and coalesce(p_declaration, false) is not true then
    raise exception 'Confirm the declaration before submitting' using errcode = '22023';
  end if;
  select coalesce(max(submission_number), 0) + 1 into v_number
  from public.project_submissions where user_id = v_user and project_id = v_s.project_id;
  if v_p.max_submissions is not null and v_number > v_p.max_submissions then
    raise exception 'You have used all % submissions for this project', v_p.max_submissions using errcode = '42501';
  end if;

  update public.project_submissions
     set status = 'submitted', submission_number = v_number, submitted_at = now(),
         declaration_text = v_p.declaration_text,
         declaration_accepted_at = case when v_p.declaration_text is not null then now() end
   where id = p_submission_id;
  return jsonb_build_object('submission_id', p_submission_id, 'submission_number', v_number, 'status', 'submitted', 'already_submitted', false);
end;
$$;

-- Records the review atomically: criterion scores, critical-requirement checks, calculated
-- score, feedback, outcome and, for a pass, lesson (and so course and path) completion.
drop function public.submit_project_review(uuid, text, jsonb, text, text, text, text, timestamptz);
create function public.submit_project_review(
  p_submission_id uuid, p_outcome text, p_scores jsonb, p_feedback text, p_strengths text,
  p_improvements text, p_next_steps text, p_expected_updated_at timestamptz, p_checks jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user      uuid := auth.uid();
  v_s         public.project_submissions;
  v_p         public.projects;
  v_lesson    public.lessons;
  v_course    uuid;
  v_awarded   integer;
  v_available integer;
  v_percent   numeric(5,2);
  v_bad       text;
begin
  if not public.can_review_projects() then raise exception 'Only reviewers can review projects' using errcode = '42501'; end if;
  if p_outcome not in ('passed', 'changes_requested', 'not_passed') then raise exception 'Invalid outcome' using errcode = '22023'; end if;
  select * into v_s from public.project_submissions where id = p_submission_id for update;
  if not found then raise exception 'Submission not found' using errcode = 'P0002'; end if;
  if v_s.user_id = v_user then raise exception 'You can''t review your own submission' using errcode = '42501'; end if;
  if v_s.status <> 'under_review' then raise exception 'This submission isn''t under review (it may already have been reviewed)' using errcode = '42501'; end if;
  if p_expected_updated_at is distinct from v_s.updated_at then
    raise exception 'This submission changed since you opened it. Reload and check before saving' using errcode = '40001';
  end if;
  select * into v_p from public.projects where id = v_s.project_id;
  if jsonb_typeof(p_scores) <> 'array' then raise exception 'Scores are missing' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_checks, '[]'::jsonb)) <> 'array' then raise exception 'Invalid critical requirement checks' using errcode = '22023'; end if;

  -- Every criterion scored exactly once, within 0..max.
  select string_agg(c.title, ', ') into v_bad
  from public.project_rubric_criteria c
  left join lateral (select x from jsonb_array_elements(p_scores) x where (x ->> 'criterion_id')::uuid = c.id) s on true
  where c.project_id = v_p.id
    and (s.x is null or jsonb_typeof(s.x -> 'points') <> 'number' or (s.x ->> 'points')::numeric <> floor((s.x ->> 'points')::numeric)
         or (s.x ->> 'points')::int < 0 or (s.x ->> 'points')::int > c.max_points);
  if v_bad is not null then raise exception 'Give every criterion a whole-number score within its range: %', v_bad using errcode = '22023'; end if;
  if (select count(*) from jsonb_array_elements(p_scores)) <> (select count(*) from public.project_rubric_criteria where project_id = v_p.id)
     or exists (select 1 from jsonb_array_elements(p_scores) x
                where not exists (select 1 from public.project_rubric_criteria c where c.id = (x ->> 'criterion_id')::uuid and c.project_id = v_p.id)) then
    raise exception 'Scores don''t match this project''s rubric' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_checks, '[]'::jsonb)) x
             where not exists (select 1 from public.project_critical_requirements r where r.id = (x ->> 'requirement_id')::uuid and r.project_id = v_p.id)) then
    raise exception 'Critical requirement checks don''t match this project' using errcode = '22023';
  end if;

  select coalesce(sum((x ->> 'points')::int), 0) into v_awarded from jsonb_array_elements(p_scores) x;
  select sum(max_points) into v_available from public.project_rubric_criteria where project_id = v_p.id;
  v_percent := round(v_awarded * 100.0 / v_available, 2);

  if p_outcome = 'passed' then
    if v_percent < v_p.pass_mark_percent then
      raise exception 'A pass needs at least % percent (this review scores %)', v_p.pass_mark_percent, v_percent using errcode = '22023';
    end if;
    if exists (select 1 from public.project_rubric_criteria c join jsonb_array_elements(p_scores) x on (x ->> 'criterion_id')::uuid = c.id
               where c.project_id = v_p.id and c.min_points is not null and (x ->> 'points')::int < c.min_points) then
      raise exception 'A pass needs every criterion to reach its minimum score' using errcode = '22023';
    end if;
    select string_agg(r.title, '; ' order by r.sort_order) into v_bad
    from public.project_critical_requirements r
    where r.project_id = v_p.id
      and not exists (select 1 from jsonb_array_elements(coalesce(p_checks, '[]'::jsonb)) x
                      where (x ->> 'requirement_id')::uuid = r.id and (x -> 'met') = 'true'::jsonb);
    if v_bad is not null then
      raise exception 'A pass needs every critical requirement to be met. Not confirmed: %', v_bad using errcode = '22023';
    end if;
    select string_agg(d.title, ', ' order by d.sort_order) into v_bad
    from public.project_deliverables d
    where d.project_id = v_p.id and d.is_required
      and not exists (select 1 from public.project_submission_files f where f.submission_id = p_submission_id and f.deliverable_id = d.id and f.upload_status = 'uploaded');
    if v_bad is not null then raise exception 'A pass needs every required deliverable. Missing: %', v_bad using errcode = '22023'; end if;
  end if;
  if p_outcome <> 'passed' and char_length(btrim(coalesce(p_feedback, '')) || btrim(coalesce(p_next_steps, ''))) = 0 then
    raise exception 'Explain what the learner should change' using errcode = '22023';
  end if;

  insert into public.project_review_scores (submission_id, criterion_id, criterion_title, max_points, points, feedback, sort_order)
  select p_submission_id, c.id, c.title, c.max_points, (x ->> 'points')::int, nullif(btrim(coalesce(x ->> 'feedback', '')), ''), c.sort_order
  from public.project_rubric_criteria c join jsonb_array_elements(p_scores) x on (x ->> 'criterion_id')::uuid = c.id
  where c.project_id = v_p.id;

  insert into public.project_review_checks (submission_id, requirement_id, requirement_title, met, sort_order)
  select p_submission_id, r.id, r.title,
         coalesce((select (x -> 'met') = 'true'::jsonb from jsonb_array_elements(coalesce(p_checks, '[]'::jsonb)) x
                   where (x ->> 'requirement_id')::uuid = r.id limit 1), false),
         r.sort_order
  from public.project_critical_requirements r where r.project_id = v_p.id;

  update public.project_submissions set
    status = p_outcome::public.submission_status, reviewed_by = v_user, reviewed_at = now(),
    points_awarded = v_awarded, points_available = v_available, score_percent = v_percent,
    feedback = nullif(btrim(coalesce(p_feedback, '')), ''), strengths = nullif(btrim(coalesce(p_strengths, '')), ''),
    improvements = nullif(btrim(coalesce(p_improvements, '')), ''), next_steps = nullif(btrim(coalesce(p_next_steps, '')), '')
  where id = p_submission_id;

  -- A pass completes the project lesson (same transaction). recalculate_course_progress also
  -- marks the learning path completed once every published course is complete.
  if p_outcome = 'passed' and v_p.lesson_id is not null then
    select * into v_lesson from public.lessons where id = v_p.lesson_id;
    if v_lesson.completion_type = 'project' and public.lesson_projects_satisfied(v_s.user_id, v_lesson.id) then
      insert into public.lesson_progress as lp (user_id, lesson_id, status, completed_at)
      values (v_s.user_id, v_lesson.id, 'completed', now())
      on conflict (user_id, lesson_id) do update set status = 'completed', completed_at = coalesce(lp.completed_at, now());
      select course_id into v_course from public.modules where id = v_lesson.module_id;
      perform public.recalculate_course_progress(v_s.user_id, v_course);
    end if;
  end if;

  return jsonb_build_object('status', p_outcome, 'points_awarded', v_awarded, 'points_available', v_available, 'score_percent', v_percent,
    'path_completed', exists (select 1 from public.enrolments e join public.courses c on c.path_id = e.path_id
                              where c.id = v_p.course_id and e.user_id = v_s.user_id and e.status = 'completed'));
end;
$$;

revoke execute on function public.save_project_draft(uuid, text, text, text) from public, anon;
revoke execute on function public.submit_project(uuid, boolean) from public, anon;
revoke execute on function public.submit_project_review(uuid, text, jsonb, text, text, text, text, timestamptz, jsonb) from public, anon;
grant execute on function public.save_project_draft(uuid, text, text, text) to authenticated;
grant execute on function public.submit_project(uuid, boolean) to authenticated;
grant execute on function public.submit_project_review(uuid, text, jsonb, text, text, text, text, timestamptz, jsonb) to authenticated;
