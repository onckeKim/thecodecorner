-- =============================================================================================
-- RELEASE-GATE FIXTURES (staging / development only)
--
-- Creates four accounts on the reserved ".test" domain for the release-gate suite:
--   gate-learner-a@thecodecorner.test   learner, onboarded, enrolled in Data Analyst
--   gate-learner-b@thecodecorner.test   learner, onboarded, enrolled, with a completed first
--                                       lesson, a submitted Excel project (file record) and a
--                                       draft Power BI project with one pending upload slot
--   gate-reviewer@thecodecorner.test    reviewer
--   gate-admin@thecodecorner.test       administrator
-- All four use the password you set in the set_config line below (never commit it; the
-- suite reads the same value from GATE_PASSWORD). Refuses to run on a database whose
-- platform_settings.deployment_environment is 'production'. Re-runnable: removes previous
-- gate accounts first. Remove with: tests/release-gate/cleanup.sql
--
-- The suite uploads learner B's draft file itself (as learner B, through the normal storage
-- policy) before testing that nobody else can read it.
-- =============================================================================================

select set_config('tcc.gate_password', 'CHANGE-ME', false);

do $$
begin
  if exists (select 1 from public.platform_settings where key = 'deployment_environment' and value #>> '{}' = 'production') then
    raise exception 'Refusing to create release-gate accounts: this database is marked as production';
  end if;
  if current_setting('tcc.gate_password', true) is null or current_setting('tcc.gate_password') = 'CHANGE-ME'
     or char_length(current_setting('tcc.gate_password')) < 12 then
    raise exception 'Set tcc.gate_password (at least 12 characters) at the top of this script first';
  end if;
end $$;

delete from public.project_submissions where user_id in (select id from auth.users where email like 'gate-%@thecodecorner.test');
delete from auth.users where email like 'gate-%@thecodecorner.test';

create or replace function pg_temp.gate_user(p_email text, p_first text, p_role text) returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                          created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email,
          extensions.crypt(current_setting('tcc.gate_password'), extensions.gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}', jsonb_build_object('first_name', p_first, 'last_name', 'Gate'), now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text, jsonb_build_object('sub', v_id::text, 'email', p_email, 'email_verified', true), 'email', now(), now(), now());
  insert into public.learner_preferences (user_id, learning_goal_id, experience_level_id, weekly_target_id, tools_answered_at)
  values (v_id, 'start-career', 'beginner', '3-5-hours', now());
  update public.profiles set onboarding_completed = true, onboarding_completed_at = now() where id = v_id;
  insert into public.enrolments (user_id, path_id) select v_id, id from public.learning_paths where slug = 'data-analyst';
  if p_role <> 'learner' then insert into public.user_roles (user_id, role_id) values (v_id, p_role); end if;
  return v_id;
end $$;

select pg_temp.gate_user('gate-learner-a@thecodecorner.test', 'Ada', 'learner');
select pg_temp.gate_user('gate-learner-b@thecodecorner.test', 'Ben', 'learner');
select pg_temp.gate_user('gate-reviewer@thecodecorner.test', 'Rae', 'reviewer');
select pg_temp.gate_user('gate-admin@thecodecorner.test', 'Abe', 'admin');

-- Learner B: one completed lesson (first published lesson of the path) and a submitted Excel project.
insert into public.lesson_progress (user_id, lesson_id, status, started_at, completed_at, last_viewed_at)
select u.id, l.id, 'completed', now(), now(), now()
from auth.users u, public.lessons l join public.modules m on m.id = l.module_id join public.courses c on c.id = m.course_id
where u.email = 'gate-learner-b@thecodecorner.test' and l.status = 'published' and l.completion_type = 'manual'
order by c.sort_order, m.sort_order, l.sort_order limit 1;

with b as (select id from auth.users where email = 'gate-learner-b@thecodecorner.test'),
p as (select id from public.projects where slug = 'mzansi-retail-sales-analysis' and status = 'published'),
s as (insert into public.project_submissions (project_id, user_id, status, submission_number, submitted_at)
      select p.id, b.id, 'submitted', 1, now() from p, b returning id, project_id, user_id),
d as (select id from public.project_deliverables where project_id = (select id from p) order by sort_order limit 1)
insert into public.project_submission_files (submission_id, deliverable_id, original_filename, extension, mime_type, declared_size, size_bytes, storage_path, upload_status, uploaded_at)
select s.id, d.id, 'ben-private.xlsx', 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 2048, 2048,
       s.user_id || '/' || s.project_id || '/' || s.id || '/' || gen_random_uuid() || '.xlsx', 'uploaded', now()
from s, d;

with b as (select id from auth.users where email = 'gate-learner-b@thecodecorner.test'),
p as (select id from public.projects where slug = 'ubuntu-logistics-operations-dashboard' and status = 'published'),
s as (insert into public.project_submissions (project_id, user_id, status)
      select p.id, b.id, 'draft' from p, b returning id, project_id, user_id),
d as (select id from public.project_deliverables where project_id = (select id from p) order by sort_order limit 1)
insert into public.project_submission_files (submission_id, deliverable_id, original_filename, extension, mime_type, declared_size, storage_path)
select s.id, d.id, 'ben-draft.pbix', 'pbix', 'application/octet-stream', 4096,
       s.user_id || '/' || s.project_id || '/' || s.id || '/' || gen_random_uuid() || '.pbix'
from s, d;

select email, (select string_agg(role_id, ',') from public.user_roles r where r.user_id = u.id) roles
from auth.users u where email like 'gate-%@thecodecorner.test' order by email;
