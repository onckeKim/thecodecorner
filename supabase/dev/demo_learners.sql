-- =============================================================================
-- DEVELOPMENT ONLY: demo learners for testing the dashboard and roadmap.
--
-- Never run this against a database with real learners. It creates six accounts on the
-- reserved ".test" domain (they can't receive email), all with the password
-- DemoLearner123, each at a different stage of the Data Analyst path:
--
--   demo-new@thecodecorner.test          onboarded, enrolled, no progress
--   demo-returning@thecodecorner.test    part-way through Data Fundamentals
--   demo-course-done@thecodecorner.test  Data Fundamentals complete (Excel unlocked)
--   demo-path-done@thecodecorner.test    every required lesson complete
--   demo-no-enrolment@thecodecorner.test onboarded but enrolment missing (tests recovery)
--   demo-onboarding@thecodecorner.test   registered, onboarding not finished
--
-- Requires the Phase 1–3 migrations and supabase/seed.sql. Run in the SQL editor.
-- Re-runnable: it removes previous demo accounts first.
-- To remove everything:  delete from auth.users where email like 'demo-%@thecodecorner.test';
-- =============================================================================

delete from auth.users where email like 'demo-%@thecodecorner.test';

create or replace function pg_temp.demo_user(p_email text, p_first text, p_last text, p_onboarded boolean, p_enrol boolean)
returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email,
          extensions.crypt('DemoLearner123', extensions.gen_salt('bf')), now() - interval '14 days',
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

do $$
declare u uuid;
  df text[] := array['what-is-data-analysis','what-does-a-data-analyst-do','understanding-datasets','understanding-kpis','data-quality-basics','structured-vs-unstructured-data','data-types'];
  all_lessons text[];
begin
  select array_agg(l.slug) into all_lessons
  from public.lessons l join public.modules m on m.id = l.module_id join public.courses c on c.id = m.course_id
  join public.learning_paths p on p.id = c.path_id
  where p.slug = 'data-analyst' and l.status = 'published' and m.status = 'published' and c.status = 'published' and l.is_required;

  perform pg_temp.demo_user('demo-new@thecodecorner.test', 'Nia', 'New', true, true);

  u := pg_temp.demo_user('demo-returning@thecodecorner.test', 'Rory', 'Returning', true, true);
  perform pg_temp.demo_progress(u, array['what-is-data-analysis'], 'completed', 3);
  perform pg_temp.demo_progress(u, array['what-does-a-data-analyst-do'], 'completed', 1);
  perform pg_temp.demo_progress(u, array['understanding-datasets'], 'in_progress', 0);

  u := pg_temp.demo_user('demo-course-done@thecodecorner.test', 'Cara', 'Complete', true, true);
  perform pg_temp.demo_progress(u, df, 'completed', 2);

  u := pg_temp.demo_user('demo-path-done@thecodecorner.test', 'Pat', 'Finished', true, true);
  perform pg_temp.demo_progress(u, all_lessons, 'completed', 5);

  perform pg_temp.demo_user('demo-no-enrolment@thecodecorner.test', 'Max', 'Missing', true, false);
  perform pg_temp.demo_user('demo-onboarding@thecodecorner.test', 'Olly', 'Onboarding', false, false);
end $$;

select p.email, p.first_name, p.onboarding_completed,
       (select count(*) from public.enrolments e where e.user_id = p.id) enrolments,
       (select count(*) from public.lesson_progress lp where lp.user_id = p.id and lp.status = 'completed') lessons_done
from public.profiles p where p.email like 'demo-%@thecodecorner.test' order by p.email;
