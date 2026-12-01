-- =============================================================================
-- The Code Corner — Phase 7: practical project engine (Excel & Power BI)
--
-- Extends the Phase 1 structure (no parallel tables):
--   projects             + type, lesson link, objectives, data dictionary, submission rules
--   project_submissions  + submission number, insight summary, rubric result, reflection;
--                          one authoritative status (draft → submitted → under_review →
--                          passed / changes_requested / not_passed, or withdrawn)
--   new: project_requirements, project_deliverables, project_rubric_criteria,
--        project_review_guides (admin-only), project_submission_files, project_review_scores
--
-- Learners never write submission state directly: every transition goes through a
-- SECURITY DEFINER function (start_project_draft, save_project_draft,
-- request_project_upload, confirm_project_upload, remove_project_file, submit_project,
-- save_project_reflection) and reviews through admin-only functions (start_project_review,
-- submit_project_review). Files go straight from the browser to the private
-- 'project-submissions' bucket with signed upload URLs that the storage policy only honours
-- for server-registered pending paths.
-- =============================================================================

-- 1. Projects --------------------------------------------------------------------------------
alter table public.projects
  add column project_type text not null default 'excel' check (project_type in (
    'excel', 'power_bi', 'sql', 'python', 'data_engineering', 'web_development', 'cybersecurity', 'cloud', 'ai')),
  add column lesson_id uuid unique references public.lessons (id) on delete set null,
  add column learning_objectives jsonb not null default '[]'::jsonb check (jsonb_typeof(learning_objectives) = 'array'),
  add column data_dictionary jsonb not null default '[]'::jsonb check (jsonb_typeof(data_dictionary) = 'array'),
  add column insight_prompt text,
  add column insight_required boolean not null default true,
  add column insight_min_chars integer not null default 0 check (insight_min_chars between 0 and 5000),
  add column required_for_completion boolean not null default true,
  add column pass_mark_percent integer not null default 70 check (pass_mark_percent between 0 and 100),
  add column max_submissions integer check (max_submissions is null or max_submissions > 0),
  add column portfolio_eligible boolean not null default false;
comment on column public.projects.brief is 'Business brief (content blocks): scenario, what management wants, what to produce.';
comment on column public.projects.lesson_id is 'The lesson (completion_type = project) this project completes when passed.';
comment on column public.projects.xp_reward is 'Reserved for the XP phase; not awarded yet.';

-- 2. Requirements, deliverables, rubric, reviewer guide --------------------------------------
create table public.project_rubric_criteria (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  title       text not null,
  description text,
  max_points  integer not null check (max_points > 0),
  min_points  integer check (min_points is null or min_points >= 0),
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (min_points is null or min_points <= max_points)
);
create index project_rubric_criteria_project_idx on public.project_rubric_criteria (project_id, sort_order);

create table public.project_requirements (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  section      text not null default 'Requirements',
  title        text not null,
  description  text,
  is_required  boolean not null default true,
  criterion_id uuid references public.project_rubric_criteria (id) on delete set null,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index project_requirements_project_idx on public.project_requirements (project_id, sort_order);
create index project_requirements_criterion_idx on public.project_requirements (criterion_id);

-- A deliverable is a file "slot" with its own type and size rules (configuration, not code).
create table public.project_deliverables (
  id                 uuid primary key default gen_random_uuid(),
  project_id         uuid not null references public.projects (id) on delete cascade,
  key                text not null check (key ~ '^[a-z0-9_]+$'),
  title              text not null,
  description        text,
  is_required        boolean not null default true,
  allowed_extensions text[] not null check (cardinality(allowed_extensions) > 0),
  max_size_bytes     bigint not null check (max_size_bytes > 0 and max_size_bytes <= 52428800),
  max_files          integer not null default 1 check (max_files between 1 and 10),
  sort_order         integer not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (project_id, key)
);
comment on column public.project_deliverables.max_size_bytes is
  'Per-file limit. Capped at 50 MB, the storage upload limit currently configured for the project.';

create table public.project_review_guides (
  project_id uuid primary key references public.projects (id) on delete cascade,
  notes      text not null,
  updated_at timestamptz not null default now()
);
comment on table public.project_review_guides is 'Reviewer-only notes (e.g. the intentional data-quality issues). Admin-only.';

-- Allowed file types: extension → MIME type stored in Storage → expected file signature.
create table public.project_file_types (
  extension   text primary key check (extension ~ '^[a-z0-9]+$'),
  mime_type   text not null,
  magic_hex   text not null check (magic_hex ~ '^[0-9a-f]+$'),
  description text not null
);
insert into public.project_file_types (extension, mime_type, magic_hex, description) values
  ('xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '504b0304', 'Excel workbook'),
  ('pbix', 'application/octet-stream', '504b0304', 'Power BI Desktop file'),
  ('pdf',  'application/pdf', '25504446', 'PDF document'),
  ('png',  'image/png', '89504e47', 'PNG image'),
  ('jpg',  'image/jpeg', 'ffd8ff', 'JPEG image'),
  ('jpeg', 'image/jpeg', 'ffd8ff', 'JPEG image');

-- 3. Submissions ----------------------------------------------------------------------------------
alter type public.submission_status rename value 'approved' to 'passed';
alter type public.submission_status add value if not exists 'not_passed';
alter type public.submission_status add value if not exists 'withdrawn';

-- Phase 1 learner write policies (and the trigger that guarded them) are replaced by the
-- workflow functions below: learners have no direct write access to submissions any more.
drop trigger guard_project_submission on public.project_submissions;
drop function public.guard_project_submission();
drop policy "users create own submissions" on public.project_submissions;
drop policy "users edit own open submissions" on public.project_submissions;
drop policy "users delete own drafts" on public.project_submissions;

alter table public.project_submissions
  drop column submission_url,
  drop column storage_path,
  drop column score,
  add column submission_number integer check (submission_number is null or submission_number > 0),
  add column insight_summary text check (insight_summary is null or char_length(insight_summary) <= 5000),
  add column review_started_at timestamptz,
  add column review_started_by uuid references auth.users (id) on delete set null,
  add column points_awarded integer check (points_awarded is null or points_awarded >= 0),
  add column points_available integer check (points_available is null or points_available > 0),
  add column score_percent numeric(5,2) check (score_percent is null or score_percent between 0 and 100),
  add column strengths text check (strengths is null or char_length(strengths) <= 5000),
  add column improvements text check (improvements is null or char_length(improvements) <= 5000),
  add column next_steps text check (next_steps is null or char_length(next_steps) <= 5000),
  add column reflection text check (reflection is null or char_length(reflection) <= 5000),
  add constraint project_submissions_feedback_length check (feedback is null or char_length(feedback) <= 10000);
comment on column public.project_submissions.notes is 'Learner notes for the reviewer.';
comment on column public.project_submissions.feedback is 'Reviewer overall feedback.';
create unique index project_submissions_number_key on public.project_submissions (user_id, project_id, submission_number);
create unique index project_submissions_one_draft on public.project_submissions (user_id, project_id) where status = 'draft';
create index project_submissions_project_status_idx on public.project_submissions (project_id, status);
create index project_submissions_review_started_by_idx on public.project_submissions (review_started_by);

create table public.project_submission_files (
  id                uuid primary key default gen_random_uuid(),
  submission_id     uuid not null references public.project_submissions (id) on delete cascade,
  deliverable_id    uuid not null references public.project_deliverables (id) on delete restrict,
  original_filename text not null check (char_length(original_filename) between 1 and 255),
  extension         text not null references public.project_file_types (extension),
  mime_type         text not null,
  declared_size     bigint not null check (declared_size > 0),
  size_bytes        bigint check (size_bytes is null or size_bytes > 0),
  storage_path      text not null unique,
  upload_status     text not null default 'pending' check (upload_status in ('pending', 'uploaded')),
  scan_status       text not null default 'not_scanned' check (scan_status in ('not_scanned', 'clean', 'infected', 'error')),
  created_at        timestamptz not null default now(),
  uploaded_at       timestamptz
);
create index project_submission_files_submission_idx on public.project_submission_files (submission_id);
create index project_submission_files_deliverable_idx on public.project_submission_files (deliverable_id);
comment on column public.project_submission_files.scan_status is 'Malware scanning is not integrated yet: files stay not_scanned and are treated as untrusted.';

create table public.project_review_scores (
  id              uuid primary key default gen_random_uuid(),
  submission_id   uuid not null references public.project_submissions (id) on delete cascade,
  criterion_id    uuid references public.project_rubric_criteria (id) on delete set null,
  criterion_title text not null,
  max_points      integer not null check (max_points > 0),
  points          integer not null check (points >= 0),
  feedback        text check (feedback is null or char_length(feedback) <= 2000),
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now(),
  check (points <= max_points),
  unique (submission_id, criterion_id)
);
create index project_review_scores_criterion_idx on public.project_review_scores (criterion_id);

-- updated_at triggers
create trigger set_updated_at before update on public.project_rubric_criteria for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.project_requirements for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.project_deliverables for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.project_review_guides for each row execute function public.set_updated_at();

-- 4. RLS ----------------------------------------------------------------------------------------------
alter table public.project_rubric_criteria enable row level security;
alter table public.project_requirements enable row level security;
alter table public.project_deliverables enable row level security;
alter table public.project_review_guides enable row level security;
alter table public.project_file_types enable row level security;
alter table public.project_submission_files enable row level security;
alter table public.project_review_scores enable row level security;

-- Project content follows project visibility (projects RLS applies inside the subquery).
create policy "read rubric of readable projects" on public.project_rubric_criteria
  for select to authenticated using (exists (select 1 from public.projects p where p.id = project_id));
create policy "read requirements of readable projects" on public.project_requirements
  for select to authenticated using (exists (select 1 from public.projects p where p.id = project_id));
create policy "read deliverables of readable projects" on public.project_deliverables
  for select to authenticated using (exists (select 1 from public.projects p where p.id = project_id));
create policy "signed-in users read allowed file types" on public.project_file_types
  for select to authenticated using (true);
create policy "admins only: project review guides" on public.project_review_guides
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
do $$
declare t text;
begin
  foreach t in array array['project_rubric_criteria', 'project_requirements', 'project_deliverables'] loop
    execute format('create policy %I on public.%I for insert to authenticated with check ((select public.is_admin()))', 'admins insert ' || t, t);
    execute format('create policy %I on public.%I for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', 'admins update ' || t, t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select public.is_admin()))', 'admins delete ' || t, t);
  end loop;
end $$;

-- Files and scores: owners (via their submission) and admins can read; nobody writes directly.
create policy "owners and admins read submission files" on public.project_submission_files
  for select to authenticated
  using (exists (select 1 from public.project_submissions s where s.id = submission_id
                 and (s.user_id = (select auth.uid()) or (select public.is_admin()))));
create policy "owners and admins read review scores" on public.project_review_scores
  for select to authenticated
  using (exists (select 1 from public.project_submissions s where s.id = submission_id
                 and (s.user_id = (select auth.uid()) or (select public.is_admin()))));

-- 5. Storage --------------------------------------------------------------------------------------------
update storage.buckets
   set file_size_limit = 52428800,
       allowed_mime_types = array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                                  'application/octet-stream', 'application/pdf', 'image/png', 'image/jpeg']
 where id = 'project-submissions';
drop policy "users manage own submission files" on storage.objects;
-- Upload: only to a path the server registered as a pending file of the learner's own draft.
create policy "learners upload registered draft files" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'project-submissions'
    and exists (
      select 1 from public.project_submission_files f
      join public.project_submissions s on s.id = f.submission_id
      where f.storage_path = name and f.upload_status = 'pending'
        and s.user_id = (select auth.uid()) and s.status = 'draft'));
-- Read: objects in the learner's own folder (only registered uploads can get there).
-- Admins keep their Phase 1 read policy.
create policy "learners read own submission files" on storage.objects
  for select to authenticated
  using (bucket_id = 'project-submissions' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- Delete: only objects inside the learner's own draft folder ({user}/{project}/{draft}/...).
-- Checked on the path rather than the file row, so a removed or abandoned upload can still be
-- cleaned up. Submitted versions can never be removed or replaced.
create policy "learners delete own draft files" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'project-submissions'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.project_submissions s
      where s.id::text = (storage.foldername(name))[3] and s.project_id::text = (storage.foldername(name))[2]
        and s.user_id = (select auth.uid()) and s.status = 'draft'));

-- 6. Access & completion helpers ----------------------------------------------------------------------
create or replace function public.assert_can_work_on_project(p_user_id uuid, p_project_id uuid)
returns public.projects
language plpgsql
security definer
set search_path = ''
as $$
declare v_p public.projects;
begin
  if p_user_id is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v_p from public.projects where id = p_project_id;
  if not found or (v_p.status <> 'published' and not public.is_admin()) then
    raise exception 'Project not found' using errcode = 'P0002';
  end if;
  if v_p.lesson_id is null then
    raise exception 'This project isn''t available yet' using errcode = '42501';
  end if;
  perform 1 from public.assert_can_study_lesson(p_user_id, v_p.lesson_id);  -- enrolment, visibility, locks
  return v_p;
end;
$$;
revoke execute on function public.assert_can_work_on_project(uuid, uuid) from public, anon, authenticated;

-- A project lesson is satisfied when every required published project on it has passed
-- (or, if none is required, any has).
create or replace function public.lesson_projects_satisfied(p_user_id uuid, p_lesson_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with p as (
    select x.id, x.required_for_completion,
           exists (select 1 from public.project_submissions s where s.project_id = x.id and s.user_id = p_user_id and s.status = 'passed') as passed
    from public.projects x where x.lesson_id = p_lesson_id and x.status = 'published'
  )
  select case
    when exists (select 1 from p where required_for_completion) then not exists (select 1 from p where required_for_completion and not passed)
    else exists (select 1 from p where passed)
  end;
$$;
revoke execute on function public.lesson_projects_satisfied(uuid, uuid) from public, anon, authenticated;

-- 7. Learner workflow -------------------------------------------------------------------------------------
-- Returns the learner's draft for the project, creating it if needed (idempotent).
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
  insert into public.project_submissions (project_id, user_id, status, notes, insight_summary)
  values (p_project_id, v_user, 'draft', v_prev.notes, v_prev.insight_summary)
  returning id into v_draft;
  return v_draft;
end;
$$;

-- Loads the learner's own draft (raises if it isn't theirs or isn't a draft any more).
create or replace function public.own_draft(p_user_id uuid, p_submission_id uuid)
returns public.project_submissions
language plpgsql
security definer
set search_path = ''
as $$
declare v_s public.project_submissions;
begin
  if p_user_id is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  select * into v_s from public.project_submissions where id = p_submission_id for update;
  if not found or v_s.user_id <> p_user_id then
    raise exception 'Submission not found' using errcode = 'P0002';
  end if;
  if v_s.status <> 'draft' then
    raise exception 'This submission has already been submitted and can''t be changed' using errcode = '42501';
  end if;
  perform public.assert_can_work_on_project(p_user_id, v_s.project_id);
  return v_s;
end;
$$;
revoke execute on function public.own_draft(uuid, uuid) from public, anon, authenticated;

create or replace function public.save_project_draft(p_submission_id uuid, p_notes text, p_insight_summary text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.own_draft(auth.uid(), p_submission_id);
  update public.project_submissions
     set notes = nullif(btrim(coalesce(p_notes, '')), ''),
         insight_summary = nullif(btrim(coalesce(p_insight_summary, '')), '')
   where id = p_submission_id;
end;
$$;

-- Registers a file the learner is about to upload and returns its storage path. The path is
-- generated here (user/project/submission/random-id.ext): learner filenames never become paths.
create or replace function public.request_project_upload(p_submission_id uuid, p_deliverable_id uuid, p_filename text, p_size bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_s    public.project_submissions;
  v_d    public.project_deliverables;
  v_ext  text;
  v_type public.project_file_types;
  v_name text;
  v_path text;
  v_id   uuid := gen_random_uuid();
begin
  v_s := public.own_draft(v_user, p_submission_id);
  select * into v_d from public.project_deliverables where id = p_deliverable_id and project_id = v_s.project_id;
  if not found then raise exception 'Unknown deliverable' using errcode = '22023'; end if;

  -- Display name: strip any path, control characters and odd whitespace; keep it short.
  v_name := regexp_replace(regexp_replace(coalesce(p_filename, ''), '^.*[\\/]', ''), '[[:cntrl:]]', '', 'g');
  v_name := btrim(regexp_replace(v_name, '\s+', ' ', 'g'));
  if v_name = '' or v_name in ('.', '..') then raise exception 'The file needs a name' using errcode = '22023'; end if;
  v_name := left(v_name, 200);
  v_ext := lower(substring(v_name from '\.([A-Za-z0-9]+)$'));
  if v_ext is null or not (v_ext = any (v_d.allowed_extensions)) then
    raise exception 'This file type isn''t accepted here. Allowed: %', array_to_string(array(select '.' || x from unnest(v_d.allowed_extensions) x), ', ') using errcode = '22023';
  end if;
  select * into v_type from public.project_file_types where extension = v_ext;
  if not found then raise exception 'This file type isn''t accepted' using errcode = '22023'; end if;
  if p_size is null or p_size <= 0 then raise exception 'The file is empty' using errcode = '22023'; end if;
  if p_size > v_d.max_size_bytes then
    raise exception 'The file is too large. The limit is % MB', round(v_d.max_size_bytes / 1048576.0) using errcode = '22023';
  end if;
  if (select count(*) from public.project_submission_files where submission_id = p_submission_id and deliverable_id = p_deliverable_id)
     >= v_d.max_files then
    raise exception 'You can upload at most % file(s) here. Remove one first', v_d.max_files using errcode = '22023';
  end if;

  v_path := format('%s/%s/%s/%s.%s', v_user, v_s.project_id, v_s.id, v_id, v_ext);
  insert into public.project_submission_files (id, submission_id, deliverable_id, original_filename, extension, mime_type, declared_size, storage_path)
  values (v_id, p_submission_id, p_deliverable_id, v_name, v_ext, v_type.mime_type, p_size, v_path);
  return jsonb_build_object('file_id', v_id, 'storage_path', v_path, 'mime_type', v_type.mime_type, 'magic_hex', v_type.magic_hex);
end;
$$;

-- Marks an upload complete after checking the stored object (size limit; the server also
-- checks the file signature before calling this).
create or replace function public.confirm_project_upload(p_file_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_f    public.project_submission_files;
  v_d    public.project_deliverables;
  v_size bigint;
begin
  select * into v_f from public.project_submission_files where id = p_file_id;
  if not found then raise exception 'File not found' using errcode = 'P0002'; end if;
  perform public.own_draft(v_user, v_f.submission_id);
  select * into v_d from public.project_deliverables where id = v_f.deliverable_id;
  select (o.metadata ->> 'size')::bigint into v_size from storage.objects o
  where o.bucket_id = 'project-submissions' and o.name = v_f.storage_path;
  if v_size is null then raise exception 'The upload didn''t finish. Please try again' using errcode = '22023'; end if;
  if v_size > v_d.max_size_bytes then raise exception 'The file is too large' using errcode = '22023'; end if;
  update public.project_submission_files set upload_status = 'uploaded', size_bytes = v_size, uploaded_at = now() where id = p_file_id;
  return jsonb_build_object('file_id', p_file_id, 'size_bytes', v_size);
end;
$$;

-- Removes a file from the learner's draft and returns its storage path (the caller deletes
-- the object first; the storage policy only allows that while the submission is a draft).
create or replace function public.remove_project_file(p_file_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare v_f public.project_submission_files;
begin
  select * into v_f from public.project_submission_files where id = p_file_id;
  if not found then raise exception 'File not found' using errcode = 'P0002'; end if;
  perform public.own_draft(auth.uid(), v_f.submission_id);
  delete from public.project_submission_files where id = p_file_id;
  return v_f.storage_path;
end;
$$;

-- Final submission. Idempotent: submitting an already submitted version returns it unchanged.
create or replace function public.submit_project(p_submission_id uuid)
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
  select coalesce(max(submission_number), 0) + 1 into v_number
  from public.project_submissions where user_id = v_user and project_id = v_s.project_id;
  if v_p.max_submissions is not null and v_number > v_p.max_submissions then
    raise exception 'You have used all % submissions for this project', v_p.max_submissions using errcode = '42501';
  end if;

  update public.project_submissions
     set status = 'submitted', submission_number = v_number, submitted_at = now()
   where id = p_submission_id;
  return jsonb_build_object('submission_id', p_submission_id, 'submission_number', v_number, 'status', 'submitted', 'already_submitted', false);
end;
$$;

create or replace function public.save_project_reflection(p_submission_id uuid, p_reflection text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_s public.project_submissions;
begin
  select * into v_s from public.project_submissions where id = p_submission_id;
  if not found or v_s.user_id is distinct from auth.uid() then raise exception 'Submission not found' using errcode = 'P0002'; end if;
  if v_s.status <> 'passed' then raise exception 'You can add a reflection once the project has passed' using errcode = '42501'; end if;
  update public.project_submissions set reflection = nullif(btrim(coalesce(p_reflection, '')), '') where id = p_submission_id;
end;
$$;

-- 8. Review (admins; a dedicated reviewer role can be added by changing can_review_projects) ------------
create or replace function public.can_review_projects()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select public.is_admin(); $$;

create or replace function public.start_project_review(p_submission_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_s public.project_submissions;
begin
  if not public.can_review_projects() then raise exception 'Only reviewers can review projects' using errcode = '42501'; end if;
  select * into v_s from public.project_submissions where id = p_submission_id for update;
  if not found then raise exception 'Submission not found' using errcode = 'P0002'; end if;
  if v_s.user_id = v_user then raise exception 'You can''t review your own submission' using errcode = '42501'; end if;
  if v_s.status = 'submitted' then
    update public.project_submissions set status = 'under_review', review_started_at = now(), review_started_by = v_user
     where id = p_submission_id returning * into v_s;
  elsif v_s.status <> 'under_review' then
    raise exception 'This submission isn''t waiting for review' using errcode = '42501';
  end if;
  return jsonb_build_object('status', v_s.status, 'updated_at', v_s.updated_at, 'review_started_by', v_s.review_started_by);
end;
$$;

-- Records the review atomically: criterion scores, calculated score, feedback, outcome and,
-- for a pass, lesson completion. p_expected_updated_at guards against conflicting reviews.
create or replace function public.submit_project_review(
  p_submission_id uuid, p_outcome text, p_scores jsonb, p_feedback text, p_strengths text,
  p_improvements text, p_next_steps text, p_expected_updated_at timestamptz)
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
  end if;
  if p_outcome <> 'passed' and char_length(btrim(coalesce(p_feedback, '')) || btrim(coalesce(p_next_steps, ''))) = 0 then
    raise exception 'Explain what the learner should change' using errcode = '22023';
  end if;

  insert into public.project_review_scores (submission_id, criterion_id, criterion_title, max_points, points, feedback, sort_order)
  select p_submission_id, c.id, c.title, c.max_points, (x ->> 'points')::int, nullif(btrim(coalesce(x ->> 'feedback', '')), ''), c.sort_order
  from public.project_rubric_criteria c join jsonb_array_elements(p_scores) x on (x ->> 'criterion_id')::uuid = c.id
  where c.project_id = v_p.id;

  update public.project_submissions set
    status = p_outcome::public.submission_status, reviewed_by = v_user, reviewed_at = now(),
    points_awarded = v_awarded, points_available = v_available, score_percent = v_percent,
    feedback = nullif(btrim(coalesce(p_feedback, '')), ''), strengths = nullif(btrim(coalesce(p_strengths, '')), ''),
    improvements = nullif(btrim(coalesce(p_improvements, '')), ''), next_steps = nullif(btrim(coalesce(p_next_steps, '')), '')
  where id = p_submission_id;

  -- A pass completes the project lesson (same transaction) when its projects are satisfied.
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

  return jsonb_build_object('status', p_outcome, 'points_awarded', v_awarded, 'points_available', v_available, 'score_percent', v_percent);
end;
$$;

-- Grants -------------------------------------------------------------------------------------------------
revoke execute on function public.start_project_draft(uuid) from public, anon;
revoke execute on function public.save_project_draft(uuid, text, text) from public, anon;
revoke execute on function public.request_project_upload(uuid, uuid, text, bigint) from public, anon;
revoke execute on function public.confirm_project_upload(uuid) from public, anon;
revoke execute on function public.remove_project_file(uuid) from public, anon;
revoke execute on function public.submit_project(uuid) from public, anon;
revoke execute on function public.save_project_reflection(uuid, text) from public, anon;
revoke execute on function public.can_review_projects() from public, anon;
revoke execute on function public.start_project_review(uuid) from public, anon;
revoke execute on function public.submit_project_review(uuid, text, jsonb, text, text, text, text, timestamptz) from public, anon;
grant execute on function public.start_project_draft(uuid) to authenticated;
grant execute on function public.save_project_draft(uuid, text, text) to authenticated;
grant execute on function public.request_project_upload(uuid, uuid, text, bigint) to authenticated;
grant execute on function public.confirm_project_upload(uuid) to authenticated;
grant execute on function public.remove_project_file(uuid) to authenticated;
grant execute on function public.submit_project(uuid) to authenticated;
grant execute on function public.save_project_reflection(uuid, text) to authenticated;
grant execute on function public.can_review_projects() to authenticated;
grant execute on function public.start_project_review(uuid) to authenticated;
grant execute on function public.submit_project_review(uuid, text, jsonb, text, text, text, text, timestamptz) to authenticated;
