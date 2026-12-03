-- =============================================================================
-- DEVELOPMENT ONLY: demo learners for testing the dashboard and roadmap.
--
-- Never run this against a database with real learners. It creates six accounts on the
-- reserved ".test" domain (they can't receive email), each at a different stage of the
-- Data Analyst path. They all share a password YOU choose: put it in the set_config line
-- below before running (at least 12 characters; it is not stored in this repository).
-- The script refuses to run when platform_settings.deployment_environment is 'production'.
--
--   demo-new@thecodecorner.test          onboarded, enrolled, no progress
--   demo-returning@thecodecorner.test    part-way through Data Fundamentals
--   demo-course-done@thecodecorner.test  Data Fundamentals complete incl. its knowledge check (Excel unlocked)
--   demo-path-done@thecodecorner.test    every required lesson complete (both practical projects and the capstone passed);
--                                        rewards are awarded by the Phase 9 triggers, including the Data Analyst certificate
--   demo-no-enrolment@thecodecorner.test onboarded but enrolment missing (tests recovery)
--   demo-onboarding@thecodecorner.test   registered, onboarding not finished
--
-- Requires the migrations, supabase/seed.sql, seed_sql.sql and seed_projects.sql. Run in the SQL editor.
-- Re-runnable: it removes previous demo accounts first.
-- To remove everything:  delete from auth.users where email like 'demo-%@thecodecorner.test';
-- =============================================================================

select set_config('tcc.demo_password', 'CHANGE-ME', false);

do $$
begin
  if exists (select 1 from public.platform_settings where key = 'deployment_environment' and value #>> '{}' = 'production') then
    raise exception 'Refusing to create demo learners: this database is marked as production';
  end if;
  if current_setting('tcc.demo_password', true) is null or current_setting('tcc.demo_password') = 'CHANGE-ME'
     or char_length(current_setting('tcc.demo_password')) < 12 then
    raise exception 'Set tcc.demo_password (at least 12 characters) at the top of this script first';
  end if;
end $$;

delete from auth.users where email like 'demo-%@thecodecorner.test';

create or replace function pg_temp.demo_user(p_email text, p_first text, p_last text, p_onboarded boolean, p_enrol boolean)
returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email,
          extensions.crypt(current_setting('tcc.demo_password'), extensions.gen_salt('bf')), now() - interval '14 days',
          '{"provider":"email","providers":["email"]}', jsonb_build_object('first_name', p_first, 'last_name', p_last),
          now() - interval '14 days', now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text, jsonb_build_object('sub', v_id::text, 'email', p_email, 'email_verified', true), 'email', now(), now(), now());

  if p_onboarded then
    insert into public.learner_preferences (user_id, learning_goal_id, experience_level_id, weekly_target_id, tools_answered_at)
    values (v_id, 'start-career', 'beginner', '3-5-hours', now());
    update public.profiles set onboarding_completed = true, onboarding_completed_at = now() - interval '10 days', timezone = 'Europe/London' where id = v_id;
  end if;
  if p_enrol then
    insert into public.enrolments (user_id, path_id, enrolled_at)
    select v_id, id, now() - interval '10 days' from public.learning_paths where slug = 'data-analyst';
  end if;
  return v_id;
end $$;

-- Marks lessons complete (or in progress) at given times, then recalculates course progress.
create or replace function pg_temp.demo_progress(p_user uuid, p_lessons text[], p_status public.progress_status, p_days_ago int)
returns void language plpgsql as $$
declare l record; i int := 0;
begin
  for l in
    select ls.id, m.course_id from public.lessons ls join public.modules m on m.id = ls.module_id
    join public.courses c on c.id = m.course_id
    where ls.slug = any(p_lessons) and ls.status = 'published'
    order by c.sort_order, m.sort_order, ls.sort_order
  loop
    insert into public.lesson_progress (user_id, lesson_id, status, started_at, last_viewed_at, completed_at)
    values (p_user, l.id, p_status,
            now() - make_interval(days => p_days_ago, mins => 60 - i),
            now() - make_interval(days => p_days_ago, mins => 30 - i),
            case when p_status = 'completed' then now() - make_interval(days => p_days_ago, mins => 30 - i) end)
    on conflict (user_id, lesson_id) do nothing;
    perform public.recalculate_course_progress(p_user, l.course_id);
    i := i + 1;
  end loop;
end $$;

-- Passes an assessment with a real, fully-correct attempt (scored by the same database
-- function learners use, so lesson/course completion follows normally).
create or replace function pg_temp.demo_pass(p_user uuid, p_title text, p_days_ago int)
returns void language plpgsql as $$
declare v_a public.assessments; v_attempt uuid;
begin
  select * into v_a from public.assessments where title = p_title and status = 'published';
  if not found then return; end if;
  insert into public.assessment_attempts (user_id, assessment_id, attempt_number, status, started_at)
  values (p_user, v_a.id, coalesce((select max(attempt_number) from public.assessment_attempts where user_id = p_user and assessment_id = v_a.id), 0) + 1,
          'in_progress', now() - make_interval(days => p_days_ago, mins => 15))
  returning id into v_attempt;
  insert into public.assessment_attempt_questions (attempt_id, question_id, position, question_type, prompt, code, points, options,
         correct_option_ids, accepted_answers, case_sensitive, explanation, selected_option_ids, text_response, answered_at)
  select v_attempt, q.id, row_number() over (order by q.sort_order), q.question_type, q.prompt, q.code, q.points,
         coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'text', o.option_text) order by o.sort_order)
                   from public.assessment_question_options o where o.question_id = q.id), '[]'),
         k.correct_option_ids, k.accepted_answers, k.case_sensitive, k.explanation,
         case when q.question_type = 'short_answer' then '{}' else k.correct_option_ids end,
         case when q.question_type = 'short_answer' then k.accepted_answers[1] end, now()
  from public.assessment_questions q join public.assessment_question_keys k on k.question_id = q.id
  where q.assessment_id = v_a.id and q.is_active;
  perform public.finalize_assessment_attempt(v_attempt, 'learner');
  update public.assessment_attempts set submitted_at = now() - make_interval(days => p_days_ago, mins => 5) where id = v_attempt;
end $$;

-- Passes every published SQL challenge with a recorded (server-equivalent) passing attempt and
-- completes the challenge lessons, as the grading function would.
create or replace function pg_temp.demo_pass_challenges(p_user uuid, p_days_ago int)
returns void language plpgsql as $$
declare e record; l record;
begin
  for e in select x.id, x.lesson_id, s.solution from public.exercises x join public.exercise_solutions s on s.exercise_id = x.id
           where x.exercise_type = 'sql' and x.status = 'published' loop
    insert into public.exercise_attempts (user_id, exercise_id, attempt_number, request_id, submitted_sql, execution_status, passed, feedback_code, result_meta, created_at)
    values (p_user, e.id, 1, gen_random_uuid(), e.solution, 'success', true, 'correct', '{}', now() - make_interval(days => p_days_ago));
  end loop;
  for l in select distinct ls.id, m.course_id from public.lessons ls join public.modules m on m.id = ls.module_id
           where ls.completion_type = 'challenge' and ls.status = 'published' loop
    insert into public.lesson_progress (user_id, lesson_id, status, started_at, last_viewed_at, completed_at)
    values (p_user, l.id, 'completed', now() - make_interval(days => p_days_ago, mins => 30), now() - make_interval(days => p_days_ago), now() - make_interval(days => p_days_ago))
    on conflict (user_id, lesson_id) do update set status = 'completed', completed_at = coalesce(public.lesson_progress.completed_at, excluded.completed_at);
    perform public.recalculate_course_progress(p_user, l.course_id);
  end loop;
end $$;

-- Gives the learner a reviewed, passed submission (85% on every criterion) for each published
-- project and completes the project lessons, as submit_project_review would. No files are
-- attached: demo submissions have no uploads in Storage.
create or replace function pg_temp.demo_pass_projects(p_user uuid, p_days_ago int)
returns void language plpgsql as $$
declare pr record; v_sub uuid; v_at timestamptz := now() - make_interval(days => p_days_ago);
begin
  for pr in select x.id, x.lesson_id, x.dataset_version, x.declaration_text, x.recommendations_required from public.projects x where x.status = 'published' and x.lesson_id is not null loop
    insert into public.project_submissions (project_id, user_id, status, submission_number, insight_summary, recommendations, dataset_version,
           declaration_text, declaration_accepted_at, submitted_at, reviewed_at,
           feedback, strengths, points_awarded, points_available, score_percent, created_at)
    values (pr.id, p_user, 'passed', 1, 'Demo insight summary.', case when pr.recommendations_required then 'Demo recommendations.' end, pr.dataset_version,
            pr.declaration_text, case when pr.declaration_text is not null then v_at - interval '2 days' end,
            v_at - interval '2 days', v_at, 'Demo review: well done.', 'Clear structure.',
            (select sum(max_points * 85 / 100) from public.project_rubric_criteria where project_id = pr.id),
            (select sum(max_points) from public.project_rubric_criteria where project_id = pr.id),
            round((select sum(max_points * 85 / 100) * 100.0 / sum(max_points) from public.project_rubric_criteria where project_id = pr.id), 2),
            v_at - interval '3 days')
    returning id into v_sub;
    insert into public.project_review_scores (submission_id, criterion_id, criterion_title, max_points, points, sort_order)
    select v_sub, c.id, c.title, c.max_points, c.max_points * 85 / 100, c.sort_order from public.project_rubric_criteria c where c.project_id = pr.id;
    insert into public.project_review_checks (submission_id, requirement_id, requirement_title, met, sort_order)
    select v_sub, r.id, r.title, true, r.sort_order from public.project_critical_requirements r where r.project_id = pr.id;
    insert into public.lesson_progress (user_id, lesson_id, status, started_at, last_viewed_at, completed_at)
    values (p_user, pr.lesson_id, 'completed', v_at - interval '3 days', v_at, v_at)
    on conflict (user_id, lesson_id) do update set status = 'completed', completed_at = coalesce(public.lesson_progress.completed_at, excluded.completed_at);
    perform public.recalculate_course_progress(p_user, (select m.course_id from public.lessons l join public.modules m on m.id = l.module_id where l.id = pr.lesson_id));
  end loop;
end $$;

do $$
declare u uuid;
  df text[] := array['what-is-data-analysis','what-does-a-data-analyst-do','understanding-datasets','understanding-kpis','data-quality-basics','structured-vs-unstructured-data','data-types'];
  all_lessons text[];
begin
  select array_agg(l.slug) into all_lessons
  from public.lessons l join public.modules m on m.id = l.module_id join public.courses c on c.id = m.course_id
  join public.learning_paths p on p.id = c.path_id
  where p.slug = 'data-analyst' and l.status = 'published' and m.status = 'published' and c.status = 'published' and l.is_required
    and l.completion_type = 'manual';  -- assessment, challenge and project lessons are completed by passing them (below)

  perform pg_temp.demo_user('demo-new@thecodecorner.test', 'Nia', 'New', true, true);

  u := pg_temp.demo_user('demo-returning@thecodecorner.test', 'Rory', 'Returning', true, true);
  perform pg_temp.demo_progress(u, array['what-is-data-analysis'], 'completed', 3);
  perform pg_temp.demo_progress(u, array['what-does-a-data-analyst-do'], 'completed', 1);
  perform pg_temp.demo_progress(u, array['understanding-datasets'], 'in_progress', 0);

  u := pg_temp.demo_user('demo-course-done@thecodecorner.test', 'Cara', 'Complete', true, true);
  perform pg_temp.demo_progress(u, df, 'completed', 2);
  perform pg_temp.demo_pass(u, 'Data Fundamentals Knowledge Check', 2);

  u := pg_temp.demo_user('demo-path-done@thecodecorner.test', 'Pat', 'Finished', true, true);
  perform pg_temp.demo_progress(u, all_lessons, 'completed', 5);
  perform pg_temp.demo_pass(u, 'Data Fundamentals Knowledge Check', 5);
  perform pg_temp.demo_pass_challenges(u, 5);
  perform pg_temp.demo_pass(u, 'SQL Basics Knowledge Check', 5);
  perform pg_temp.demo_pass_projects(u, 5);

  perform pg_temp.demo_user('demo-no-enrolment@thecodecorner.test', 'Max', 'Missing', true, false);
  perform pg_temp.demo_user('demo-onboarding@thecodecorner.test', 'Olly', 'Onboarding', false, false);
end $$;

select p.email, p.first_name, p.onboarding_completed,
       (select count(*) from public.enrolments e where e.user_id = p.id) enrolments,
       (select count(*) from public.lesson_progress lp where lp.user_id = p.id and lp.status = 'completed') lessons_done
from public.profiles p where p.email like 'demo-%@thecodecorner.test' order by p.email;
