-- RLS & learner-progress test suite.
-- Runs on a plain PostgreSQL database prepared with supabase_stubs.sql + the
-- migration + seed.sql (see supabase/tests/README.md). Every check raises an
-- exception on failure, so the script stops at the first broken rule.

\set ON_ERROR_STOP 1
\set QUIET 1

create schema if not exists tests;
grant usage on schema tests to anon, authenticated;

create or replace function tests.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'FAILED: %', label; end if;
  raise notice 'ok - %', label;
end $$;

-- Passes only if the statement raises an error (or affects zero rows when allow_noop).
create or replace function tests.denied(stmt text, label text, allow_noop boolean default false) returns void language plpgsql as $$
declare n integer;
begin
  begin
    execute stmt;
    get diagnostics n = row_count;
  exception when others then
    raise notice 'ok - % (denied: %)', label, sqlerrm;
    return;
  end;
  if allow_noop and n = 0 then
    raise notice 'ok - % (no rows affected)', label;
    return;
  end if;
  raise exception 'FAILED: % (statement succeeded, % rows)', label, n;
end $$;

-- Test helper: fills an attempt's answers from its protected snapshot (runs as the test
-- owner, so it bypasses RLS like a person who knows the answers would type them).
-- mode: 'correct' | 'wrong'. p_match limits it to questions whose prompt matches (ILIKE).
create or replace function tests.answer(p_attempt uuid, p_mode text, p_match text default '%') returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.assessment_attempt_questions q set
    selected_option_ids = case
      when q.question_type = 'short_answer' then '{}'
      when p_mode = 'correct' then q.correct_option_ids
      else array[(select (o ->> 'id')::uuid from jsonb_array_elements(q.options) o
                  where not ((o ->> 'id')::uuid = any (q.correct_option_ids)) limit 1)] end,
    text_response = case when q.question_type <> 'short_answer' then null
                         when p_mode = 'correct' then q.accepted_answers[1] else 'not the answer' end,
    answered_at = now()
  where q.attempt_id = p_attempt and q.prompt ilike p_match;
end $$;
grant execute on all functions in schema tests to anon, authenticated;

-- Test users ------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'alice@example.test', '{"display_name":"Alice"}'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@example.test',   '{}'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@example.test', '{"display_name":"Ada Admin"}');
insert into public.user_roles (user_id, role_id) values ('00000000-0000-0000-0000-0000000000ad', 'admin');

select tests.ok((select count(*) = 3 from public.profiles), 'signup trigger creates profiles');
select tests.ok((select display_name = 'bob' from public.profiles where email = 'bob@example.test'), 'display name falls back to email prefix');
select tests.ok((select count(*) = 3 from public.user_roles where role_id = 'learner'), 'every new user gets the learner role');

-- Anonymous visitor -----------------------------------------------------------------
begin;
set local role anon;
select tests.ok((select count(*) = 1 from public.learning_paths), 'anon sees the published path');
select tests.ok((select count(*) = 5 from public.courses), 'anon sees published courses');
select tests.ok((select count(*) = 27 from public.lessons), 'anon sees the 27 published lessons');
select tests.ok((select count(*) = 0 from public.lessons where status = 'draft'), 'anon cannot see draft lessons');
select tests.ok((select count(*) = 0 from public.profiles), 'anon cannot read profiles');
select tests.ok((select count(*) = 0 from public.assessment_question_keys), 'anon cannot read assessment answer keys');
select tests.ok((select count(*) = 0 from public.assessments), 'assessments require sign-in');
select tests.denied($$update public.lessons set title = 'hacked'$$, 'anon cannot edit lessons', true);
select tests.denied($$select public.complete_lesson((select id from public.lessons limit 1))$$, 'anon cannot call complete_lesson');
commit;

-- Learner Alice ---------------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

select tests.ok((select count(*) = 1 from public.profiles), 'Alice sees only her own profile');
select tests.ok((select count(*) = 1 from public.user_roles), 'Alice sees only her own roles');
select tests.ok(not public.is_admin(), 'Alice is not an admin');

update public.profiles set display_name = 'Alice A.', username = 'alice', bio = 'Learning SQL', timezone = 'Europe/Amsterdam'
 where id = auth.uid();
select tests.ok((select display_name = 'Alice A.' from public.profiles), 'Alice can edit her own profile');
select tests.denied($$update public.profiles set email = 'x@evil.test' where id = auth.uid()$$, 'Alice cannot change the synced email column');
select tests.denied($$update public.profiles set display_name = 'pwned' where email = 'bob@example.test'$$, 'Alice cannot edit Bob''s profile', true);
select tests.denied($$update public.profiles set timezone = 'Mars/Olympus' where id = auth.uid()$$, 'invalid timezone is rejected');
select tests.denied($$insert into public.user_roles (user_id, role_id) values (auth.uid(), 'admin')$$, 'Alice cannot make herself admin');
select tests.denied($$insert into public.lesson_progress (user_id, lesson_id, status, completed_at) select auth.uid(), id, 'completed', now() from public.lessons limit 1$$, 'Alice cannot write lesson progress directly');
select tests.denied($$insert into public.xp_transactions (user_id, amount, source_type) values (auth.uid(), 99999, 'admin_adjustment')$$, 'Alice cannot grant herself XP');
select tests.denied($$insert into public.user_achievements (user_id, achievement_id) select auth.uid(), id from public.achievements limit 1$$, 'Alice cannot award herself achievements');
select tests.denied($$select public.award_xp(auth.uid(), 500, 'lesson', gen_random_uuid(), 'x')$$, 'internal award_xp is not callable');
select tests.denied($$select public.recalculate_course_progress(auth.uid(), (select id from public.courses limit 1))$$, 'internal progress recalculation is not callable');
select tests.denied($$update public.platform_settings set value = 'false'$$, 'Alice cannot change platform settings', true);
select tests.denied($$update public.lessons set status = 'published' where status = 'draft'$$, 'Alice cannot publish lessons', true);

select tests.denied($$select public.complete_lesson((select id from public.lessons where slug = 'what-is-data-analysis'))$$, 'cannot complete a lesson before enrolling');

insert into public.enrolments (path_id) select id from public.learning_paths where slug = 'data-analyst';
select tests.ok((select count(*) = 1 from public.enrolments where user_id = auth.uid()), 'Alice can enrol herself');
select tests.denied($$insert into public.enrolments (user_id, path_id) select '00000000-0000-0000-0000-00000000000b', id from public.learning_paths$$, 'Alice cannot enrol Bob');
select tests.denied($$update public.enrolments set status = 'completed'$$, 'Alice cannot mark her enrolment completed', true);

select tests.ok(public.start_lesson((select id from public.lessons where slug = 'what-is-data-analysis')) = 'in_progress', 'start_lesson marks a lesson in progress');
select tests.ok((select not (public.complete_lesson(id) ->> 'already_completed')::boolean from public.lessons where slug = 'what-is-data-analysis'), 'completing a lesson records it as newly completed');
select tests.ok((select (public.complete_lesson(id) ->> 'already_completed')::boolean from public.lessons where slug = 'what-is-data-analysis'), 'completing it again is reported as already completed (idempotent)');
select tests.ok((select count(*) = 1 from public.lesson_progress where lesson_id = (select id from public.lessons where slug = 'what-is-data-analysis')), 'repeat completion keeps a single progress row');
select tests.ok(public.start_lesson((select id from public.lessons where slug = 'what-is-data-analysis')) = 'completed', 'revisiting never downgrades a completed lesson');
select tests.ok((select total_xp = 20 and lessons_completed = 1 and achievements_earned = 1 from public.get_learning_summary()), 'Phase 9: completing a reading lesson awards 20 XP once and First Steps (repeat completion adds nothing)');
select tests.ok((select completed_lessons = 1 and total_lessons = 8 and status = 'in_progress' from public.course_progress), 'course progress counts published required lessons only');
select tests.denied($$select public.complete_lesson((select id from public.lessons where slug = 'grouping-and-aggregation'))$$, 'cannot complete a draft lesson');
commit;

-- Prerequisites ------------------------------------------------------------------------
update public.platform_settings set value = 'true' where key = 'enforce_prerequisites';

begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select tests.denied($$select public.complete_lesson((select id from public.lessons where slug = 'navigating-workbooks'))$$, 'Excel is locked until Data Fundamentals is complete');
select public.complete_lesson(l.id)
from public.lessons l join public.modules m on m.id = l.module_id join public.courses c on c.id = m.course_id
where c.slug = 'data-fundamentals' and l.completion_type = 'manual' order by m.sort_order, l.sort_order;
select tests.ok((select cp.status = 'in_progress' from public.course_progress cp join public.courses c on c.id = cp.course_id where c.slug = 'data-fundamentals'), 'Data Fundamentals stays incomplete until its knowledge check is passed');
create temp table t_alice_attempt as select public.start_assessment_attempt(id) as id from public.assessments where title = 'Data Fundamentals Knowledge Check';
select tests.answer((select id from t_alice_attempt), 'correct');
select public.submit_assessment_attempt((select id from t_alice_attempt));
select tests.ok((select cp.status = 'completed' and cp.percent_complete = 100 from public.course_progress cp join public.courses c on c.id = cp.course_id where c.slug = 'data-fundamentals'), 'Data Fundamentals is complete');
select tests.ok((select not (public.complete_lesson(id) ->> 'already_completed')::boolean from public.lessons where slug = 'navigating-workbooks'), 'Excel unlocks once its prerequisite is complete');
select tests.ok((select count(*) = count(distinct reward_event_id) and sum(amount) = (select sum(xp_awarded) from public.reward_events where status = 'processed') from public.xp_transactions), 'Phase 9: the XP ledger has exactly one award per processed event');
select tests.denied($$select public.complete_lesson((select id from public.lessons where slug = 'what-is-sql'))$$, 'SQL course is still locked');
commit;

-- Learner Bob: isolation ---------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select tests.ok((select count(*) = 0 from public.lesson_progress), 'Bob cannot see Alice''s lesson progress');
select tests.ok((select count(*) = 0 from public.xp_transactions), 'Bob cannot see Alice''s XP');
select tests.ok((select count(*) = 0 from public.enrolments), 'Bob cannot see Alice''s enrolment');
select tests.ok((select count(*) = 0 from public.user_achievements), 'Bob cannot see Alice''s achievements');
select tests.ok((select total_xp = 0 from public.get_learning_summary()), 'Bob''s summary only counts his own XP');
select tests.denied($$delete from public.lesson_progress$$, 'Bob cannot delete anyone''s progress', true);

-- Project submissions: learners have no direct write access (workflow functions only)
select tests.denied($$insert into public.project_submissions (project_id, status) select id, 'draft' from public.projects limit 1$$, 'learners cannot insert submissions directly');
select tests.denied($$insert into public.project_submissions (project_id, status) select id, 'passed' from public.projects limit 1$$, 'Bob cannot create a passed submission');
select tests.denied($$update public.project_submissions set status = 'passed'$$, 'Bob cannot pass a submission', true);
commit;

-- Storage ---------------------------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select tests.denied($$insert into storage.objects (bucket_id, name) values ('project-submissions', '00000000-0000-0000-0000-00000000000b/report.pdf')$$, 'learners cannot upload to unregistered paths, even in their own folder');
select tests.denied($$insert into storage.objects (bucket_id, name) values ('project-submissions', '00000000-0000-0000-0000-00000000000a/report.pdf')$$, 'Bob cannot upload into Alice''s folder');
select tests.denied($$insert into storage.objects (bucket_id, name) values ('learning-resources', 'lesson.pdf')$$, 'learners cannot upload learning resources');
commit;

-- Admin ------------------------------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select tests.ok(public.is_admin(), 'admin is recognised');
select tests.ok((select count(*) = 28 from public.lessons), 'admin sees draft lessons too');
select tests.ok((select count(*) = 20 from public.assessment_question_keys), 'admin can read answer keys');
select tests.ok((select count(*) = 3 from public.profiles), 'admin can list all profiles');
update public.lessons set status = 'published' where slug = 'grouping-and-aggregation';
select tests.ok((select published_at is not null from public.lessons where slug = 'grouping-and-aggregation'), 'publishing stamps published_at');
update public.lessons set status = 'draft' where slug = 'grouping-and-aggregation';
select tests.ok((select not (public.complete_lesson(id) ->> 'already_completed')::boolean from public.lessons where slug = 'what-is-sql'), 'admins bypass locks and enrolment for testing');
commit;


-- =====================================================================================
-- Phase 2: profiles, onboarding & role security
-- =====================================================================================
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', 'carol@example.test', '{"first_name":"Carol","last_name":"Jones"}');
select tests.ok((select first_name = 'Carol' and last_name = 'Jones' and display_name = 'Carol Jones' and not onboarding_completed
                 from public.profiles where email = 'carol@example.test'), 'sign-up stores first/last name; display name defaults to full name');

begin;
set local role anon;
select tests.ok((select count(*) = 8 from public.learning_goals), 'onboarding goals are readable');
select tests.ok((select count(*) = 4 from public.experience_levels) and (select count(*) = 4 from public.weekly_learning_targets) and (select count(*) = 6 from public.tools), 'experience, weekly and tool options are readable');
select tests.ok((select count(*) = 0 from public.learner_preferences), 'anon cannot read preferences');
select tests.denied($$select public.complete_onboarding()$$, 'anon cannot complete onboarding');
commit;

begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select public.ensure_profile();
select public.ensure_profile();
select tests.ok((select count(*) = 1 from public.profiles) and (select count(*) = 1 from public.user_roles), 'ensure_profile is idempotent (no duplicates)');
select tests.denied($$update public.profiles set onboarding_completed = true, onboarding_completed_at = now() where id = auth.uid()$$, 'learner cannot mark onboarding complete directly');
select tests.denied($$select public.complete_onboarding()$$, 'cannot complete onboarding before answering');
update public.profiles set first_name = 'Caz' where id = auth.uid();
select tests.ok((select first_name = 'Caz' from public.profiles), 'learner can edit own first name');

insert into public.learner_preferences (user_id) values (auth.uid());
update public.learner_preferences set learning_goal_id = 'learn-sql' where user_id = auth.uid();
select tests.denied($$update public.learner_preferences set learning_goal_id = 'not-a-goal' where user_id = auth.uid()$$, 'unknown goal is rejected');
update public.learner_preferences set experience_level_id = 'beginner' where user_id = auth.uid();
insert into public.learner_tools (user_id, tool_id) values (auth.uid(), 'excel'), (auth.uid(), 'sql');
update public.learner_preferences set tools_answered_at = now() where user_id = auth.uid();
select tests.denied($$select public.complete_onboarding()$$, 'weekly target is still required');
update public.learner_preferences set weekly_target_id = '3-5-hours' where user_id = auth.uid();

select tests.denied($$insert into public.learner_preferences (user_id) values ('00000000-0000-0000-0000-00000000000a')$$, 'cannot create preferences for another learner');
select tests.denied($$update public.learner_preferences set learning_goal_id = 'learn-sql' where user_id = '00000000-0000-0000-0000-00000000000a'$$, 'cannot edit another learner''s preferences', true);
select tests.denied($$insert into public.learner_tools (user_id, tool_id) values ('00000000-0000-0000-0000-00000000000a', 'python')$$, 'cannot add tools for another learner');
select tests.denied($$update public.learner_preferences set user_id = '00000000-0000-0000-0000-00000000000a' where user_id = auth.uid()$$, 'cannot reassign preferences to another user');
select tests.denied($$insert into public.learning_goals (id, label) values ('hack', 'Hack')$$, 'learners cannot add onboarding options');
select tests.denied($$insert into public.user_roles (user_id, role_id) values (auth.uid(), 'admin')$$, 'learner cannot grant themselves admin (Phase 2 re-check)');

select tests.ok((select (public.complete_onboarding() ->> 'enrolment_created')::boolean), 'completing onboarding enrols in Data Analyst');
select tests.ok((select not (public.complete_onboarding() ->> 'enrolment_created')::boolean), 'completing again does not create a second enrolment');
select tests.ok((select count(*) = 1 from public.enrolments e join public.learning_paths p on p.id = e.path_id where p.slug = 'data-analyst'), 'exactly one Data Analyst enrolment');
select tests.ok((select onboarding_completed and onboarding_completed_at is not null from public.profiles), 'profile marked onboarded with timestamp');
commit;

begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select tests.ok((select count(*) = 0 from public.learner_preferences) and (select count(*) = 0 from public.learner_tools), 'Bob cannot see Carol''s onboarding answers');
select tests.ok((select count(*) = 1 from public.profiles), 'Bob still sees only his own profile');
commit;


-- =====================================================================================
-- Phase 3: required lessons, empty courses, enrolment recovery
-- =====================================================================================
select tests.ok(public.prerequisites_enforced(), 'prerequisites are enforced by default');

-- Optional lessons don't count towards completion
insert into public.lessons (module_id, slug, title, status, is_required, created_by)
select id, 'optional-extra', 'Optional extra', 'published', false, null from public.modules where slug = 'introduction-to-data-analysis';
select tests.ok((select count(*) = 8 from public.course_lesson_ids((select id from public.courses where slug = 'data-fundamentals'))), 'optional lessons are excluded from course totals');
select tests.ok(public.is_course_completed('00000000-0000-0000-0000-00000000000a', (select id from public.courses where slug = 'data-fundamentals')), 'Alice''s completed course stays complete after an optional lesson is added');

-- A course with no required lessons doesn't block the next course
insert into public.learning_paths (slug, title, status, created_by) values ('test-path', 'Test path', 'published', null);
insert into public.courses (path_id, slug, title, sort_order, status, created_by)
select id, 'empty-course', 'Empty course', 1, 'published'::public.content_status, null::uuid from public.learning_paths where slug = 'test-path'
union all select id, 'after-empty', 'After empty', 2, 'published', null from public.learning_paths where slug = 'test-path';
insert into public.course_prerequisites (course_id, required_course_id)
select (select id from public.courses where slug = 'after-empty'), (select id from public.courses where slug = 'empty-course');
select tests.ok(public.is_course_unlocked('00000000-0000-0000-0000-00000000000b', (select id from public.courses where slug = 'after-empty')), 'an empty prerequisite course does not lock the next course');

-- Enrolment recovery
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'dana@example.test', '{"first_name":"Dana","last_name":"Lost"}');
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
select tests.denied($$select public.ensure_default_enrolment()$$, 'enrolment recovery requires completed onboarding');
commit;
update public.profiles set onboarding_completed = true, onboarding_completed_at = now() where id = '00000000-0000-0000-0000-0000000000d1';
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
select tests.ok((select (public.ensure_default_enrolment() ->> 'created')::boolean), 'missing enrolment is restored');
select tests.ok((select not (public.ensure_default_enrolment() ->> 'created')::boolean), 'running recovery again does not duplicate');
select tests.ok((select count(*) = 1 from public.enrolments), 'exactly one enrolment after recovery');
select tests.denied($$select public.complete_lesson((select id from public.lessons where slug = 'navigating-workbooks'))$$, 'locked Excel lesson cannot be completed directly by a learner');
commit;
update public.enrolments set status = 'withdrawn' where user_id = '00000000-0000-0000-0000-0000000000d1';
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
select tests.ok((select public.ensure_default_enrolment() ->> 'status' = 'withdrawn'), 'recovery never silently re-activates a withdrawn enrolment');
commit;


-- =====================================================================================
-- Phase 4: lesson engine
-- =====================================================================================
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'erin@example.test', '{"first_name":"Erin","last_name":"Engine"}');
update public.profiles set onboarding_completed = true, onboarding_completed_at = now() where id = '00000000-0000-0000-0000-0000000000e1';
insert into public.enrolments (user_id, path_id) select '00000000-0000-0000-0000-0000000000e1', id from public.learning_paths where slug = 'data-analyst';
insert into storage.objects (bucket_id, name) values
  ('learning-resources', 'data-analyst/data-fundamentals/sample-orders.csv'),
  ('learning-resources', 'data-analyst/excel/locked-file.xlsx'),
  ('learning-resources', 'unlisted/secret.pdf');
insert into public.lesson_resources (lesson_id, title, resource_type, resource_format, storage_path)
select id, 'Locked workbook', 'file', 'spreadsheet', 'data-analyst/excel/locked-file.xlsx' from public.lessons where slug = 'navigating-workbooks';
-- A lesson reserved for a future assessment engine, and one with no content
insert into public.lessons (module_id, slug, title, status, completion_type, content, sort_order, created_by)
select id, 'kpi-quiz', 'KPI quiz', 'published', 'assessment', '[{"type":"paragraph","text":"Quiz"}]', 10, null from public.modules where slug = 'introduction-to-data-analysis';
insert into public.lessons (module_id, slug, title, status, content, sort_order, is_required, created_by)
select id, 'empty-lesson', 'Empty lesson', 'published', '[]', 11, false, null from public.modules where slug = 'introduction-to-data-analysis';

select tests.ok((select count(*) = 3 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'lesson_type' and e.enumlabel in ('practical', 'resource', 'mixed')), 'new lesson types exist');
select tests.ok((select lesson_type = 'reading' from public.lessons where slug = 'what-is-sql'), 'article lessons are now reading lessons');

begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select public.start_lesson(id) from public.lessons where slug = 'what-is-data-analysis';
create temp table t_first as select started_at, last_viewed_at from public.lesson_progress where user_id = auth.uid();
select public.start_lesson(id) from public.lessons where slug = 'what-is-data-analysis';
select public.start_lesson(id) from public.lessons where slug = 'what-is-data-analysis';
select tests.ok((select count(*) = 1 from public.lesson_progress where user_id = auth.uid()), 'opening a lesson repeatedly keeps one progress row');
select tests.ok((select lp.started_at = f.started_at and lp.last_viewed_at = f.last_viewed_at and lp.status = 'in_progress'
                 from public.lesson_progress lp, t_first f where lp.user_id = auth.uid()), 'revisits within a minute don''t rewrite timestamps (throttled)');
select public.complete_lesson(id) from public.lessons where slug = 'what-is-data-analysis';
create temp table t_done as select completed_at from public.lesson_progress where user_id = auth.uid();
select public.complete_lesson(id) from public.lessons where slug = 'what-is-data-analysis';
select tests.ok((select lp.completed_at = d.completed_at from public.lesson_progress lp, t_done d where lp.user_id = auth.uid()), 'repeat completion keeps the original completed_at');
select tests.ok(public.start_lesson((select id from public.lessons where slug = 'what-is-data-analysis')) = 'completed', 'reopening a completed lesson keeps it completed');
select tests.denied($$select public.complete_lesson((select id from public.lessons where slug = 'kpi-quiz'))$$, 'assessment lessons cannot be completed manually');
select tests.denied($$select public.complete_lesson((select id from public.lessons where slug = 'empty-lesson'))$$, 'lessons without content cannot be completed');
select tests.ok(public.can_access_lesson(auth.uid(), (select id from public.lessons where slug = 'understanding-kpis')), 'access rule: unlocked lesson is accessible');
select tests.ok(not public.can_access_lesson(auth.uid(), (select id from public.lessons where slug = 'navigating-workbooks')), 'access rule: locked course lesson is not accessible');
select tests.ok(not public.can_access_lesson(auth.uid(), (select id from public.lessons where slug = 'grouping-and-aggregation')), 'access rule: draft lesson is not accessible');
select tests.ok((select count(*) = 1 from storage.objects where name = 'data-analyst/data-fundamentals/sample-orders.csv'), 'resource of an accessible lesson can be downloaded');
select tests.ok((select count(*) = 0 from storage.objects where name = 'data-analyst/excel/locked-file.xlsx'), 'resource of a locked lesson cannot be downloaded');
select tests.ok((select count(*) = 0 from storage.objects where name = 'unlisted/secret.pdf'), 'files not attached to any lesson cannot be downloaded');
commit;

begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select tests.ok(not public.can_access_lesson(auth.uid(), (select id from public.lessons where slug = 'what-is-data-analysis')), 'access rule: not enrolled means no access');
select tests.ok(not public.can_access_lesson('00000000-0000-0000-0000-0000000000e1', (select id from public.lessons where slug = 'what-is-data-analysis')), 'access rule: learners can''t probe another learner''s access');
select tests.ok((select count(*) = 0 from storage.objects where bucket_id = 'learning-resources'), 'unenrolled learners can''t download any resource file');
commit;

select tests.denied($$delete from public.lessons where slug = 'what-is-data-analysis'$$, 'a lesson with learner progress cannot be hard-deleted');


-- =====================================================================================
-- Phase 5: assessment engine
-- =====================================================================================
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'frank@example.test', '{"first_name":"Frank","last_name":"Quiz"}');
update public.profiles set onboarding_completed = true, onboarding_completed_at = now() where id = '00000000-0000-0000-0000-0000000000f1';
insert into public.enrolments (user_id, path_id) select '00000000-0000-0000-0000-0000000000f1', id from public.learning_paths where slug = 'data-analyst';

-- Test-only assessments: an optional, timed one with 2 attempts and hidden feedback; a draft;
-- an invalid one; and one with no questions.
insert into public.assessments (lesson_id, title, assessment_type, pass_mark_percent, max_attempts, time_limit_seconds,
       show_answers_after_submission, show_explanations, required_for_completion, status, created_by)
select id, t.title, 'quiz', 50, t.max_attempts, t.time_limit, false, false, false, 'draft', null
from public.lessons, (values ('Timed practice', 2, 60), ('Draft quiz', null, null), ('Broken quiz', null, null), ('Empty quiz', null, null)) as t(title, max_attempts, time_limit)
where slug = 'what-is-data-analysis';
insert into public.assessment_questions (assessment_id, question_type, prompt, points, sort_order)
select id, 'single_choice', 'Pick B', 1, 1 from public.assessments where title in ('Timed practice', 'Draft quiz', 'Broken quiz');
insert into public.assessment_question_options (question_id, option_text, sort_order)
select q.id, x.t, x.o from public.assessment_questions q, (values ('A', 1), ('B', 2)) x(t, o) where q.prompt = 'Pick B';
insert into public.assessment_question_keys (question_id, correct_option_ids, explanation)
select q.id, case when a.title = 'Broken quiz' then array(select id from public.assessment_question_options where question_id = q.id)
                  else array(select id from public.assessment_question_options where question_id = q.id and option_text = 'B') end,
       'B is right'
from public.assessment_questions q join public.assessments a on a.id = q.assessment_id where q.prompt = 'Pick B';
update public.assessments set status = 'published' where title = 'Timed practice';
select tests.denied($$update public.assessments set status = 'published' where title = 'Broken quiz'$$, 'a single-choice question with two correct options blocks publishing');
select tests.denied($$update public.assessments set status = 'published' where title = 'Empty quiz'$$, 'an assessment without questions cannot be published');
select tests.ok(cardinality(public.assessment_problems((select id from public.assessments where title = 'Data Fundamentals Knowledge Check'))) = 0, 'seeded knowledge check is valid');
select tests.ok(not exists (select 1 from information_schema.columns where table_name = 'assessment_question_options' and column_name ilike '%correct%'), 'learner-readable options table holds no correctness data');

begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
select tests.ok((select count(*) = 0 from public.assessment_question_keys), 'learners cannot read answer keys');
select tests.ok((select count(*) = 0 from public.assessment_attempt_questions), 'learners cannot read attempt snapshots directly');
select tests.ok((select count(*) = 10 from public.assessment_questions q join public.assessments a on a.id = q.assessment_id where a.title = 'Data Fundamentals Knowledge Check'), 'learners can read published question wording');
select tests.ok((select count(*) = 0 from public.assessments where title = 'Draft quiz'), 'draft assessments are invisible to learners');
select tests.denied($$select public.start_assessment_attempt((select id from public.assessments where title = 'Draft quiz'))$$, 'cannot start an unpublished assessment (direct id)');
select tests.denied($$select public.start_assessment_attempt((select id from public.assessments where title = 'SQL Basics Knowledge Check'))$$, 'cannot start an assessment in a locked course');
select tests.denied($$insert into public.assessment_attempts (user_id, assessment_id, attempt_number, status) select auth.uid(), id, 1, 'in_progress' from public.assessments where title = 'Data Fundamentals Knowledge Check'$$, 'learners cannot create attempts directly');
select tests.denied($$update public.assessments set pass_mark_percent = 0$$, 'learners cannot change pass marks', true);
select tests.denied($$select public.finalize_assessment_attempt(gen_random_uuid(), 'learner')$$, 'learners cannot call the internal scoring function');
select tests.denied($$select public.lesson_assessments_satisfied('00000000-0000-0000-0000-00000000000a', gen_random_uuid())$$, 'learners cannot probe another learner''s assessment results');

-- Attempt 1: start, resume, stable order, no answer leakage, save validation, fail
create temp table t_a1 as select public.start_assessment_attempt(id) as id from public.assessments where title = 'Data Fundamentals Knowledge Check';
select tests.ok((select public.start_assessment_attempt(id) = (select id from t_a1) from public.assessments where title = 'Data Fundamentals Knowledge Check'), 'starting again resumes the active attempt (refresh-safe)');
select tests.ok((select count(*) = 1 and max(attempt_number) = 1 from public.assessment_attempts where user_id = auth.uid()), 'one attempt, numbered 1');
create temp table t_g1 as select public.get_assessment_attempt((select id from t_a1)) as j;
select tests.ok((select jsonb_array_length(j -> 'questions') = 10 from t_g1), 'the attempt presents 10 questions');
select tests.ok((select bool_and(not (q ?| array['correct_option_ids', 'accepted_answer', 'explanation', 'is_correct', 'points_earned'])) from t_g1, jsonb_array_elements(j -> 'questions') q)
                 and (select (j -> 'questions')::text not like '%Every analysis starts%' from t_g1),
                'before submission the attempt payload contains no answers, keys or explanations');
select tests.ok((select (select jsonb_agg(q -> 'id') from jsonb_array_elements(j -> 'questions') q) = (select jsonb_agg(q -> 'id') from jsonb_array_elements(public.get_assessment_attempt((select id from t_a1)) -> 'questions') q) from t_g1),
                'question order is stable within an attempt');
select tests.ok((select (select jsonb_agg(q -> 'options') from jsonb_array_elements(j -> 'questions') q) = (select jsonb_agg(q -> 'options') from jsonb_array_elements(public.get_assessment_attempt((select id from t_a1)) -> 'questions') q) from t_g1),
                'option order is stable within an attempt');
create temp table t_q as select (q ->> 'id')::uuid as id, q ->> 'question_type' as qtype, q -> 'options' as options from t_g1, jsonb_array_elements(j -> 'questions') q;
select tests.denied($$select public.save_assessment_answer((select id from t_q where qtype = 'single_choice' limit 1), array[gen_random_uuid()], null)$$, 'saving an option from another question is rejected');
select tests.denied($$select public.save_assessment_answer((select id from t_q where qtype = 'single_choice' limit 1), (select array_agg((o ->> 'id')::uuid) from t_q, jsonb_array_elements(options) o where t_q.id = (select id from t_q where qtype = 'single_choice' limit 1)), null)$$, 'single-choice questions accept only one option');
select tests.ok((select (public.save_assessment_answer(id, array[(options -> 0 ->> 'id')::uuid], null) ->> 'saved')::boolean from t_q where qtype = 'single_choice' limit 1), 'a learner can save an answer');
select tests.ok((select (public.save_assessment_answer(id, null, '  hello  ') ->> 'answered')::boolean from t_q where qtype = 'short_answer' limit 1), 'a short answer can be saved');
select tests.ok((select (q ->> 'answered')::boolean and q ->> 'text_response' = 'hello' from jsonb_array_elements(public.get_assessment_attempt((select id from t_a1)) -> 'questions') q where (q ->> 'id')::uuid = (select id from t_q where qtype = 'short_answer' limit 1)), 'saved answers are restored (trimmed)');
select tests.answer((select id from t_a1), 'wrong');
create temp table t_r1 as select public.submit_assessment_attempt((select id from t_a1)) as r;
select tests.ok((select not (r ->> 'passed')::boolean and (r ->> 'percent')::numeric = 0 and (r ->> 'points_available')::int = 12 from t_r1), 'all-wrong attempt: 0/12, failed (server scored)');
select tests.ok((select not exists (select 1 from public.lesson_progress lp join public.lessons l on l.id = lp.lesson_id where lp.user_id = auth.uid() and l.slug = 'data-fundamentals-knowledge-check' and lp.status = 'completed')), 'a failed required assessment leaves its lesson incomplete');
select tests.ok((select (public.submit_assessment_attempt((select id from t_a1)) ->> 'already_submitted')::boolean), 'submitting twice is idempotent');
select tests.ok((select count(*) = 1 from public.assessment_attempts where user_id = auth.uid() and status = 'submitted'), 'double submission keeps one result');
select tests.denied($$select public.save_assessment_answer((select id from t_q limit 1), null, 'x')$$, 'answers cannot change after submission');
select tests.denied($$update public.assessment_attempts set passed = true, percent = 100$$, 'learners cannot set passed or score on their attempts', true);
select tests.ok((select not passed from public.assessment_attempts where id = (select id from t_a1)), 'the failed result is unchanged');
select tests.ok((select (q ? 'correct_option_ids') and (q ? 'explanation') and (q ? 'is_correct') from jsonb_array_elements(public.get_assessment_attempt((select id from t_a1)) -> 'questions') q limit 1), 'after submission, review shows answers and explanations when the assessment allows it');

-- Attempt 2: weighted points, 8/12 = 66.67% fails
create temp table t_a2 as select public.start_assessment_attempt(id) as id from public.assessments where title = 'Data Fundamentals Knowledge Check';
select tests.ok((select attempt_number = 2 from public.assessment_attempts where id = (select id from t_a2)), 'a retake is attempt 2 with a new id');
select tests.ok((select (select string_agg(q ->> 'prompt', '|' order by (q ->> 'position')::int) from jsonb_array_elements(public.get_assessment_attempt((select id from t_a1)) -> 'questions') q)
                    <> (select string_agg(q ->> 'prompt', '|' order by (q ->> 'position')::int) from jsonb_array_elements(public.get_assessment_attempt((select id from t_a2)) -> 'questions') q)),
                'shuffled question order differs between attempts');
select tests.answer((select id from t_a2), 'correct');
select tests.answer((select id from t_a2), 'wrong', '%Select all that apply%');
select tests.ok((select (r ->> 'points_earned')::int = 8 and (r ->> 'percent')::numeric = 66.67 and not (r ->> 'passed')::boolean from (select public.submit_assessment_attempt((select id from t_a2)) r) x), 'weighted scoring: 8/12 points = 66.67%, below 70% fails');

-- Attempt 3: short-answer normalisation, 11/12 passes and completes the lesson
create temp table t_a3 as select public.start_assessment_attempt(id) as id from public.assessments where title = 'Data Fundamentals Knowledge Check';
select tests.answer((select id from t_a3), 'correct');
create temp table t_q3 as select (x ->> 'id')::uuid as id, x ->> 'prompt' as prompt, x -> 'options' as options from jsonb_array_elements(public.get_assessment_attempt((select id from t_a3)) -> 'questions') x;
select public.save_assessment_answer(id, null, '  KEY performance   Indicator ') from t_q3 where prompt like 'What does the abbreviation KPI%';
select public.save_assessment_answer(id, null, 'integer') from t_q3 where prompt like 'A column that only holds%';
create temp table t_r3 as select public.submit_assessment_attempt((select id from t_a3)) as r;
select tests.ok((select (r ->> 'points_earned')::int = 11 and (r ->> 'passed')::boolean and (r ->> 'lesson_completed')::boolean from t_r3), 'case/space-insensitive short answer accepted, wrong one rejected: 11/12 passes');
select tests.ok((select count(*) = 1 from public.lesson_progress lp join public.lessons l on l.id = lp.lesson_id where lp.user_id = auth.uid() and l.slug = 'data-fundamentals-knowledge-check' and lp.status = 'completed'), 'passing the required assessment completes its lesson');
select tests.ok((select completed_lessons = 1 from public.course_progress cp join public.courses c on c.id = cp.course_id where cp.user_id = auth.uid() and c.slug = 'data-fundamentals'), 'course progress counts the assessment lesson');

-- Attempt 4: a later low score doesn't undo the pass
create temp table t_a4 as select public.start_assessment_attempt(id) as id from public.assessments where title = 'Data Fundamentals Knowledge Check';
select tests.answer((select id from t_a4), 'wrong');
select public.submit_assessment_attempt((select id from t_a4));
select tests.ok((select count(*) = 1 from public.lesson_progress lp join public.lessons l on l.id = lp.lesson_id where lp.user_id = auth.uid() and l.slug = 'data-fundamentals-knowledge-check' and lp.status = 'completed'), 'a later failed retake keeps the lesson completed');
select tests.ok((select max(percent) = 91.67 and count(*) = 4 from public.assessment_attempts where user_id = auth.uid()), 'all attempts are kept; best score is 91.67%');

-- Optional, timed, limited assessment with hidden feedback
create temp table t_t1 as select public.start_assessment_attempt(id) as id from public.assessments where title = 'Timed practice';
select tests.ok((select expires_at between now() + interval '59 seconds' and now() + interval '61 seconds' from public.assessment_attempts where id = (select id from t_t1)), 'timed attempt expiry comes from the server start time');
select tests.answer((select id from t_t1), 'correct');
select tests.ok((select (r ->> 'passed')::boolean and not (r ->> 'lesson_completed')::boolean from (select public.submit_assessment_attempt((select id from t_t1)) r) x), 'passing an optional quiz on a manual lesson doesn''t complete the lesson');
select tests.ok((select not (q ? 'correct_option_ids') and not (q ? 'explanation') and (q ? 'is_correct') from jsonb_array_elements(public.get_assessment_attempt((select id from t_t1)) -> 'questions') q limit 1), 'hidden feedback settings are enforced by the server');
create temp table t_t2 as select public.start_assessment_attempt(id) as id from public.assessments where title = 'Timed practice';
create temp table t_t2_pre as select id from t_t2;
create temp table t_qt as select (x ->> 'id')::uuid as id, x -> 'options' as options from jsonb_array_elements((select public.get_assessment_attempt(id) from t_t2_pre) -> 'questions') x;
commit;

-- time passes (simulated by moving the attempt's expiry into the past)
update public.assessment_attempts set expires_at = now() - interval '1 minute' where id = (select id from t_t2);

begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
select tests.ok((select (public.save_assessment_answer(id, array[(options -> 0 ->> 'id')::uuid], null) ->> 'expired')::boolean from t_qt limit 1),
                'answers after the time limit are refused and the attempt is auto-submitted');
select tests.ok((select status = 'submitted' and submission_reason = 'time_limit' from public.assessment_attempts where id = (select id from t_t2)), 'expired attempt is scored with reason time_limit');
select tests.denied($$select public.start_assessment_attempt((select id from public.assessments where title = 'Timed practice'))$$, 'max attempts (2) cannot be exceeded');
commit;

begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select tests.ok((select count(*) = 0 from public.assessment_attempts), 'Bob cannot see Frank''s attempts');
select tests.denied($$select public.get_assessment_attempt((select id from t_a1))$$, 'Bob cannot open Frank''s result by id');
select tests.denied($$select public.submit_assessment_attempt((select id from t_a3))$$, 'Bob cannot submit Frank''s attempt');
select tests.denied($$select public.save_assessment_answer((select id from t_q limit 1), null, 'x')$$, 'Bob cannot answer Frank''s attempt');
select tests.denied($$select public.start_assessment_attempt((select id from public.assessments where title = 'Data Fundamentals Knowledge Check'))$$, 'an unenrolled learner cannot start an assessment');
commit;


-- =====================================================================================
-- Phase 6: SQL challenges
-- =====================================================================================
insert into private.server_secrets (name, value) values ('sql_grader', 'test-secret-0123456789abcdef0123456789abcdef');
-- Test helpers that sign requests exactly like the app server does.
create or replace function tests.now_s() returns bigint language sql as $$ select extract(epoch from now())::bigint $$;
create or replace function tests.sign(p_payload text) returns text language sql security definer set search_path = '' as $$
  select encode(extensions.hmac(p_payload, (select value from private.server_secrets where name = 'sql_grader'), 'sha256'), 'hex') $$;
create or replace function tests.ex(p_slug text) returns uuid language sql as $$ select id from public.exercises where slug = p_slug $$;
create or replace function tests.key(p_slug text) returns jsonb language sql as $$
  select public.get_sql_challenge_key(tests.ex(p_slug), tests.now_s(), tests.sign(format('key|%s|%s|%s', tests.ex(p_slug), auth.uid(), tests.now_s()))) $$;
create or replace function tests.record(p_slug text, p_passed boolean, p_req uuid default gen_random_uuid(), p_sql text default 'SELECT 1', p_status text default 'success', p_code text default null) returns jsonb language sql as $$
  select public.record_sql_attempt(tests.ex(p_slug), p_req, p_sql, p_status, p_passed, coalesce(p_code, case when p_passed then 'correct' else 'values_mismatch' end), '{"row_count":1}', 12, tests.now_s(),
    tests.sign(format('attempt|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s', tests.ex(p_slug), auth.uid(), p_req, tests.now_s(), case when p_passed then 1 else 0 end, p_status,
      coalesce(p_code, case when p_passed then 'correct' else 'values_mismatch' end), 12, encode(extensions.digest(p_sql, 'sha256'), 'hex'), encode(extensions.digest('{"row_count":1}', 'sha256'), 'hex')))) $$;
grant execute on all functions in schema tests to authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'grace@example.test', '{"first_name":"Grace","last_name":"Query"}');
update public.profiles set onboarding_completed = true, onboarding_completed_at = now() where id = '00000000-0000-0000-0000-0000000000a1';
insert into public.enrolments (user_id, path_id) select '00000000-0000-0000-0000-0000000000a1', id from public.learning_paths where slug = 'data-analyst';

select tests.ok((select count(*) = 18 from public.exercises where exercise_type = 'sql' and status = 'published'), '18 SQL challenges are published');
select tests.ok((select bool_and(cardinality(public.exercise_problems(id)) = 0) from public.exercises where exercise_type = 'sql' and status = 'published'), 'every published challenge passes validation');
select tests.ok(not exists (select 1 from public.exercises where title = 'Customers in Amsterdam' and status = 'published'), 'the Phase 1 placeholder exercise is not published');

begin;
set local role anon;
select tests.ok((select count(*) = 0 from public.sql_datasets), 'anon cannot read datasets');
select tests.ok((select count(*) = 0 from public.exercise_attempts), 'anon cannot read attempts');
commit;

begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select tests.ok((select count(*) = 2 from public.sql_datasets), 'learners read published dataset metadata');
select tests.ok((select count(*) = 18 from public.exercises where exercise_type = 'sql'), 'learners read published challenge instructions');
select tests.ok((select count(*) > 0 from public.exercise_hints), 'learners read hints');
select tests.ok((select count(*) = 0 from public.exercise_solutions), 'learners cannot read expected results or model solutions');
select tests.denied($$select * from private.server_secrets$$, 'learners cannot read the grading secret');
select tests.denied($$select private.verify_server_signature('x', 'y', 1)$$, 'learners cannot call private functions');
select tests.denied($$select public.set_sql_grader_secret(repeat('x', 40))$$, 'learners cannot set the grading secret');
select tests.denied($$select public.get_sql_challenge_key(tests.ex('revenue-by-branch'), tests.now_s(), 'deadbeef')$$, 'a forged signature is refused');
select tests.denied($$select public.get_sql_challenge_key(tests.ex('revenue-by-branch'), tests.now_s() - 600, tests.sign(format('key|%s|%s|%s', tests.ex('revenue-by-branch'), auth.uid(), tests.now_s() - 600)))$$, 'an expired signed request is refused');
select tests.denied($$select tests.key('all-customers')$$, 'challenges in a locked course cannot be attempted');
select tests.denied($$select public.get_sql_challenge_solution(tests.ex('all-customers'))$$, 'model solutions are unavailable before passing');
commit;

-- Unlock the SQL course for Grace (complete Data Fundamentals and Excel).
insert into public.lesson_progress (user_id, lesson_id, status, completed_at)
select '00000000-0000-0000-0000-0000000000a1', l.id, 'completed', now()
from public.lessons l join public.modules m on m.id = l.module_id join public.courses c on c.id = m.course_id
where c.slug in ('data-fundamentals', 'excel-for-data-analysis') and l.status = 'published';
select public.recalculate_course_progress('00000000-0000-0000-0000-0000000000a1', c.id) from public.courses c where c.slug in ('data-fundamentals', 'excel-for-data-analysis');

begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select tests.ok((select tests.key('revenue-by-branch') -> 'expected_columns' = '["branch_name","total_revenue"]'::jsonb), 'the signed server request receives the protected definition');
create temp table t_req as select gen_random_uuid() as id;
select tests.ok((select (r ->> 'attempt_number')::int = 1 and not (r ->> 'passed')::boolean from (select tests.record('all-customers', false, (select id from t_req)) r) x), 'a failed attempt is stored as attempt 1');
select tests.ok((select (r ->> 'already_recorded')::boolean from (select tests.record('all-customers', false, (select id from t_req)) r) x), 'replaying the same request is idempotent');
select tests.ok((select count(*) = 1 from public.exercise_attempts where user_id = auth.uid()), 'replays create no duplicate attempts');
select tests.denied($$select public.record_sql_attempt(tests.ex('all-customers'), gen_random_uuid(), 'SELECT 1', 'success', true, 'correct', '{}', 1, tests.now_s(), tests.sign(format('attempt|%s|%s|x', tests.ex('all-customers'), auth.uid())))$$, 'a pass with a non-matching signature is refused');
select tests.denied($$insert into public.exercise_attempts (user_id, exercise_id, attempt_number, request_id, submitted_sql, execution_status, passed, feedback_code) values (auth.uid(), tests.ex('all-customers'), 9, gen_random_uuid(), 'x', 'success', true, 'correct')$$, 'learners cannot insert attempts directly');
select tests.denied($$update public.exercise_attempts set passed = true$$, 'learners cannot change attempt results', true);
select tests.ok((select not passed from public.exercise_attempts where user_id = auth.uid()), 'the stored result is unchanged');
select tests.ok((select tests.record('all-customers', true) ->> 'attempt_number' = '2'), 'attempt numbers increase per learner and challenge');
select tests.ok(not exists (select 1 from public.lesson_progress lp join public.lessons l on l.id = lp.lesson_id where lp.user_id = auth.uid() and l.slug = 'selecting-columns' and lp.status = 'completed'), 'one of three required challenges doesn''t complete the lesson');
select tests.record('customer-names-and-provinces', true);
select tests.ok((select (tests.record('rename-with-alias', true) ->> 'lesson_completed')::boolean), 'passing every required challenge completes the lesson');
select tests.ok((select completed_lessons >= 1 from public.course_progress cp join public.courses c on c.id = cp.course_id where cp.user_id = auth.uid() and c.slug = 'sql-for-data-analysis'), 'SQL course progress counts the challenge lesson');
select tests.record('all-customers', false);
select tests.ok(exists (select 1 from public.lesson_progress lp join public.lessons l on l.id = lp.lesson_id where lp.user_id = auth.uid() and l.slug = 'selecting-columns' and lp.status = 'completed'), 'a later failed attempt doesn''t undo completion');
commit;
update public.exercise_attempts set created_at = created_at - interval '5 minutes' where user_id = '00000000-0000-0000-0000-0000000000a1';
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select tests.ok((select public.get_sql_challenge_solution(tests.ex('all-customers')) = 'SELECT * FROM customers;'), 'the model solution is available after passing (configured after_pass)');
-- optional challenge doesn't block; required ones do
select tests.record('delayed-shipments', true);
select tests.record('western-cape-customers', true);
select tests.ok((select (tests.record('large-delivered-shipments', true) ->> 'lesson_completed')::boolean), 'an unattempted optional challenge doesn''t block lesson completion');
select tests.ok((select (tests.record('explore-heavy-durban-shipments', false) ->> 'lesson_completed')::boolean), 'failing an optional challenge keeps the lesson complete');
insert into public.exercise_hint_reveals (user_id, hint_id) select auth.uid(), id from public.exercise_hints where exercise_id = tests.ex('revenue-by-branch') and sort_order = 1;
select tests.ok((select count(*) = 1 from public.exercise_hint_reveals), 'learners can record their own hint use');
select tests.denied($$insert into public.exercise_hint_reveals (user_id, hint_id) select '00000000-0000-0000-0000-00000000000b', id from public.exercise_hints limit 1$$, 'learners cannot record hint use for someone else');
commit;

-- Rate limit and attempt limit
update public.exercise_attempts set created_at = created_at - interval '5 minutes' where user_id = '00000000-0000-0000-0000-0000000000a1';
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select tests.record('top-five-shipments', false) from generate_series(1, 10);
select tests.denied($$select tests.key('top-five-shipments')$$, 'more than 10 graded submissions a minute are refused (before grading)');
select tests.denied($$select tests.record('top-five-shipments', false)$$, 'more than 10 graded submissions a minute are refused (when recording)');
commit;
update public.exercise_attempts set created_at = created_at - interval '5 minutes' where user_id = '00000000-0000-0000-0000-0000000000a1';
update public.exercises set max_attempts = 10 where slug = 'top-five-shipments';
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select tests.denied($$select tests.key('top-five-shipments')$$, 'the attempt limit is enforced before grading');
select tests.denied($$select tests.record('top-five-shipments', true)$$, 'the attempt limit is enforced when recording');
commit;
update public.exercises set max_attempts = null where slug = 'top-five-shipments';

-- Another learner
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select tests.ok((select count(*) = 0 from public.exercise_attempts), 'learners cannot read other learners'' SQL or results');
select tests.ok((select count(*) = 0 from public.exercise_hint_reveals), 'learners cannot see other learners'' hint use');
select tests.denied($$select public.record_sql_attempt(tests.ex('all-customers'), gen_random_uuid(), 'SELECT 1', 'success', true, 'correct', '{}', 1, tests.now_s(),
  tests.sign(format('attempt|%s|%s|%s|%s|1|success|correct|1|%s|%s', tests.ex('all-customers'), '00000000-0000-0000-0000-0000000000a1', gen_random_uuid(), tests.now_s(), encode(extensions.digest('SELECT 1', 'sha256'), 'hex'), encode(extensions.digest('{}', 'sha256'), 'hex'))))$$,
  'a signature for another learner can''t be used to record attempts');
select tests.denied($$select tests.key('all-customers')$$, 'unenrolled learners cannot attempt challenges');
commit;

-- Content integrity
update public.exercises set status = 'draft' where slug = 'unique-destinations';
update public.exercise_solutions set dataset_checksum = repeat('0', 64) where exercise_id = (select id from public.exercises where slug = 'unique-destinations');
select tests.denied($$update public.exercises set status = 'published' where slug = 'unique-destinations'$$, 'a challenge whose expected result came from another dataset version cannot be published');
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select tests.denied($$select tests.key('unique-destinations')$$, 'unpublished challenges cannot be attempted');
commit;

-- =============================================================================================
-- Phase 7: practical projects (drafts, uploads, submission, review, completion)
-- =============================================================================================
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000b7', 'pat@example.test', '{"first_name":"Pat"}'),
  ('00000000-0000-0000-0000-0000000000b8', 'quinn@example.test', '{"first_name":"Quinn"}'),
  ('00000000-0000-0000-0000-0000000000b9', 'rae@example.test', '{"first_name":"Rae"}');
update public.profiles set onboarding_completed = true, onboarding_completed_at = now() where id in ('00000000-0000-0000-0000-0000000000b7', '00000000-0000-0000-0000-0000000000b8', '00000000-0000-0000-0000-0000000000b9');
insert into public.enrolments (user_id, path_id) select u, p.id from public.learning_paths p, unnest(array['00000000-0000-0000-0000-0000000000b7', '00000000-0000-0000-0000-0000000000b8', '00000000-0000-0000-0000-0000000000b9']::uuid[]) u where p.slug = 'data-analyst';
-- Pat and Quinn have finished Data Fundamentals and Excel Essentials; Rae hasn't started.
insert into public.lesson_progress (user_id, lesson_id, status, completed_at)
select u, l.id, 'completed', now()
from public.lessons l join public.modules m on m.id = l.module_id join public.courses c on c.id = m.course_id,
     unnest(array['00000000-0000-0000-0000-0000000000b7', '00000000-0000-0000-0000-0000000000b8']::uuid[]) u
where (c.slug = 'data-fundamentals' or m.slug = 'excel-essentials') and l.status = 'published';
select public.recalculate_course_progress(u, c.id) from public.courses c, unnest(array['00000000-0000-0000-0000-0000000000b7', '00000000-0000-0000-0000-0000000000b8']::uuid[]) u where c.slug in ('data-fundamentals', 'excel-for-data-analysis');

create or replace function tests.project(p_slug text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.projects where slug = p_slug $$;
create or replace function tests.deliverable(p_slug text, p_key text) returns uuid language sql stable security definer set search_path = '' as $$
  select d.id from public.project_deliverables d join public.projects p on p.id = d.project_id where p.slug = p_slug and d.key = p_key $$;
create or replace function tests.sub(p_user uuid, p_status text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.project_submissions where user_id = p_user and status::text = p_status order by created_at desc limit 1 $$;
create or replace function tests.scores(p_slug text, p_percent int) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('criterion_id', id, 'points', (max_points * p_percent / 100), 'feedback', 'Noted.')) from public.project_rubric_criteria
  where project_id = (select id from public.projects where slug = p_slug) $$;
-- Confirms an upload the way the app server does: signed with the server secret.
create or replace function tests.confirm(p_file uuid) returns jsonb language sql as $$
  select public.confirm_project_upload(p_file, tests.now_s(), tests.sign(format('project-upload|%s|%s|%s', p_file, auth.uid(), tests.now_s()))) $$;
create or replace function tests.upload(p_sub uuid, p_deliverable uuid, p_name text, p_size bigint) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  v := public.request_project_upload(p_sub, p_deliverable, p_name, p_size);
  insert into storage.objects (bucket_id, name, metadata) values ('project-submissions', v ->> 'storage_path', jsonb_build_object('size', p_size));
  return tests.confirm((v ->> 'file_id')::uuid);
end $$;
create or replace function tests.stored(p_path text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from storage.objects where bucket_id = 'project-submissions' and name = p_path) $$;
grant execute on all functions in schema tests to anon, authenticated;

-- Content and access -----------------------------------------------------------------------------
select tests.ok((select count(*) = 3 from public.projects where status = 'published' and lesson_id is not null), 'three published projects (two practical + capstone), each attached to a lesson');
select tests.ok(not exists (select 1 from public.projects where slug = 'retail-sales-analysis' and status = 'published'), 'the Phase 1 placeholder project is not published');
select tests.ok((select sum(max_points) = 100 from public.project_rubric_criteria where project_id = tests.project('mzansi-retail-sales-analysis')), 'Excel rubric totals 100 points');
select tests.ok((select sum(max_points) = 100 from public.project_rubric_criteria where project_id = tests.project('ubuntu-logistics-operations-dashboard')), 'Power BI rubric totals 100 points');
select tests.ok((select pass_mark_percent = 70 and completion_type = 'project' from public.projects p join public.lessons l on l.id = p.lesson_id where p.slug = 'mzansi-retail-sales-analysis'), 'pass mark and completion strategy are stored as data');

begin;
set local role anon;
select tests.denied($$select public.start_project_draft(tests.project('mzansi-retail-sales-analysis'))$$, 'anonymous visitors cannot start a project');
select tests.ok((select count(*) = 0 from public.project_review_guides), 'anonymous visitors cannot read reviewer guides');
commit;

begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b9","role":"authenticated"}';
select tests.denied($$select public.start_project_draft(tests.project('mzansi-retail-sales-analysis'))$$, 'a learner who hasn''t finished the prerequisites cannot start the project');
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select tests.denied($$select public.start_project_draft(tests.project('mzansi-retail-sales-analysis'))$$, 'an unenrolled learner cannot start the project');
commit;

-- Pat: draft, uploads, submission ---------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b7","role":"authenticated"}';
select tests.ok((select count(*) >= 10 from public.project_requirements where project_id = tests.project('mzansi-retail-sales-analysis')), 'learners can read project requirements');
select tests.ok((select count(*) = 5 from public.project_rubric_criteria where project_id = tests.project('mzansi-retail-sales-analysis')), 'learners can read the rubric');
select tests.ok((select count(*) = 0 from public.project_review_guides), 'learners cannot read reviewer guides');
select public.start_project_draft(tests.project('mzansi-retail-sales-analysis'));
select tests.ok(public.start_project_draft(tests.project('mzansi-retail-sales-analysis')) = tests.sub(auth.uid(), 'draft'), 'starting again returns the same draft (idempotent)');
select tests.ok((select count(*) = 1 from public.project_submissions), 'one draft per learner and project');
select tests.denied($$update public.project_submissions set status = 'submitted'$$, 'learners cannot change submission status directly', true);
select tests.denied($$update public.project_submissions set score_percent = 100$$, 'learners cannot set a score', true);
select tests.denied($$select public.request_project_upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-retail-sales-analysis', 'workbook'), 'analysis.xlsm', 1000)$$, 'macro-enabled .xlsm workbooks are rejected');
select tests.denied($$select public.request_project_upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-retail-sales-analysis', 'workbook'), 'setup.exe', 1000)$$, 'executables are rejected');
select tests.denied($$select public.request_project_upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-retail-sales-analysis', 'workbook'), 'analysis', 1000)$$, 'files without an extension are rejected');
select tests.denied($$select public.request_project_upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-retail-sales-analysis', 'workbook'), 'big.xlsx', 20971521)$$, 'files over the deliverable size limit are rejected');
select tests.denied($$select public.request_project_upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('ubuntu-logistics-operations-dashboard', 'report'), 'report.pbix', 1000)$$, 'a deliverable from another project is rejected');
create temporary table t_up as select public.request_project_upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-retail-sales-analysis', 'workbook'), '../../etc/My Analysis.XLSX', 54321) as v;
select tests.ok((select v ->> 'storage_path' like '00000000-0000-0000-0000-0000000000b7/' || tests.project('mzansi-retail-sales-analysis') || '/' || tests.sub(auth.uid(), 'draft') || '/%.xlsx' from t_up), 'the storage path is generated by the server ({learner}/{project}/{submission}/{id}.ext)');
select tests.ok((select original_filename = 'My Analysis.XLSX' and upload_status = 'pending' from public.project_submission_files), 'the display filename is sanitised (no path)');
select tests.denied($$select public.request_project_upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-retail-sales-analysis', 'workbook'), 'second.xlsx', 1000)$$, 'a single-file deliverable cannot take a second file');
select tests.denied($$select public.submit_project(tests.sub(auth.uid(), 'draft'))$$, 'cannot submit while a file is still pending');
select tests.denied($$select tests.confirm((select (v ->> 'file_id')::uuid from t_up))$$, 'an upload cannot be confirmed before the file exists in storage');
select tests.denied($$insert into storage.objects (bucket_id, name) values ('project-submissions', '00000000-0000-0000-0000-0000000000b7/other/path.xlsx')$$, 'learners cannot upload to a path the server didn''t register');
insert into storage.objects (bucket_id, name, metadata) select 'project-submissions', v ->> 'storage_path', '{"size":54321}' from t_up;
select tests.denied($$select public.confirm_project_upload((select (v ->> 'file_id')::uuid from t_up), tests.now_s(), 'forged')$$, 'learners cannot confirm an upload themselves (skipping the server''s file-signature check)');
select tests.denied($$select public.confirm_project_upload((select (v ->> 'file_id')::uuid from t_up), tests.now_s() - 600, tests.sign(format('project-upload|%s|%s|%s', (select v ->> 'file_id' from t_up), auth.uid(), tests.now_s() - 600)))$$, 'an expired upload confirmation is rejected');
select tests.ok((select (tests.confirm((v ->> 'file_id')::uuid) ->> 'size_bytes')::bigint = 54321 from t_up), 'the upload is confirmed from the stored object''s real size');
select tests.denied($$update public.project_submission_files set upload_status = 'pending'$$, 'learners cannot edit file records directly', true);
-- Remove and re-upload
select tests.ok((select public.remove_project_file((v ->> 'file_id')::uuid) = v ->> 'storage_path' from t_up), 'removing a draft file returns its path for deletion');
delete from storage.objects where name = (select v ->> 'storage_path' from t_up);
select tests.ok((select not tests.stored(v ->> 'storage_path') from t_up), 'learners can delete their own draft files (after the file record is removed)');
select tests.denied($$delete from storage.objects where bucket_id = 'project-submissions' and name like '00000000-0000-0000-0000-0000000000b8/%'$$, 'learners cannot delete other learners'' files', true);
select tests.upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-retail-sales-analysis', 'workbook'), 'mzansi.xlsx', 120000);
select public.save_project_draft(tests.sub(auth.uid(), 'draft'), 'Cleaned in Power Query.', 'Electronics drives 37% of revenue.');
select tests.ok((select notes = 'Cleaned in Power Query.' and insight_summary like 'Electronics%' from public.project_submissions), 'draft notes and insight summary are saved');
create temporary table t_s1 as select public.submit_project(tests.sub(auth.uid(), 'draft')) as v;
select tests.ok((select (v ->> 'submission_number')::int = 1 and v ->> 'status' = 'submitted' from t_s1), 'submitting assigns submission #1');
select tests.ok((select (public.submit_project((v ->> 'submission_id')::uuid) ->> 'already_submitted')::boolean from t_s1), 'submitting twice is idempotent');
select tests.ok((select count(*) = 1 and bool_and(submitted_at is not null) from public.project_submissions), 'double submission keeps one submission');
select tests.denied($$select public.save_project_draft((select (v ->> 'submission_id')::uuid from t_s1), 'changed', 'changed')$$, 'a submitted version cannot be edited');
select tests.denied($$select public.request_project_upload((select (v ->> 'submission_id')::uuid from t_s1), tests.deliverable('mzansi-retail-sales-analysis', 'workbook'), 'new.xlsx', 1000)$$, 'files cannot be added to a submitted version');
select tests.denied($$select public.remove_project_file((select id from public.project_submission_files limit 1))$$, 'files cannot be removed from a submitted version');
delete from storage.objects where bucket_id = 'project-submissions';
select tests.ok((select tests.stored(storage_path) from public.project_submission_files limit 1), 'submitted files cannot be deleted from storage');
select tests.ok((select count(*) = 1 from storage.objects where bucket_id = 'project-submissions'), 'learners can read their own submitted file');
select tests.denied($$select public.start_project_draft(tests.project('mzansi-retail-sales-analysis'))$$, 'a new draft cannot start while a submission waits for review');
select tests.denied($$select public.start_project_review((select (v ->> 'submission_id')::uuid from t_s1))$$, 'learners cannot start a review');
select tests.denied($$select public.submit_project_review((select (v ->> 'submission_id')::uuid from t_s1), 'passed', tests.scores('mzansi-retail-sales-analysis', 100), 'x', null, null, null, now())$$, 'learners cannot review (or pass) their own work');
select tests.denied($$select public.save_project_reflection((select (v ->> 'submission_id')::uuid from t_s1), 'Learned a lot')$$, 'reflection is only available after passing');
commit;

-- Other learners can't see Pat's work
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b8","role":"authenticated"}';
select tests.ok((select count(*) = 0 from public.project_submissions), 'learners cannot see other learners'' submissions');
select tests.ok((select count(*) = 0 from public.project_submission_files), 'learners cannot see other learners'' files');
select tests.ok((select count(*) = 0 from storage.objects where bucket_id = 'project-submissions'), 'learners cannot download other learners'' files');
select tests.denied($$select public.submit_project(tests.sub('00000000-0000-0000-0000-0000000000b7', 'submitted'))$$, 'learners cannot submit someone else''s draft');
commit;

-- Review: changes requested ------------------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select tests.ok((select count(*) = 3 from public.project_review_guides), 'admins can read reviewer guides');
select tests.ok((select count(*) = 1 from storage.objects where bucket_id = 'project-submissions'), 'admins can read submitted files');
select tests.denied($$select public.submit_project_review(tests.sub('00000000-0000-0000-0000-0000000000b7', 'submitted'), 'passed', tests.scores('mzansi-retail-sales-analysis', 80), 'x', null, null, null, now())$$, 'a review must be started before it is recorded');
select tests.ok((select public.start_project_review(tests.sub('00000000-0000-0000-0000-0000000000b7', 'submitted')) ->> 'status' = 'under_review'), 'starting a review moves the submission to under review');
create temporary table t_rev as select id, updated_at from public.project_submissions where status = 'under_review';
select tests.denied($$select public.submit_project_review((select id from t_rev), 'changes_requested', tests.scores('mzansi-retail-sales-analysis', 50), 'Fix duplicates', null, null, null, now() - interval '1 day')$$, 'a stale review is rejected (optimistic concurrency)');
select tests.denied($$select public.submit_project_review((select id from t_rev), 'changes_requested', (select tests.scores('mzansi-retail-sales-analysis', 50) - 0), 'Fix duplicates', null, null, null, (select updated_at from t_rev))$$, 'every criterion must be scored');
select tests.denied($$select public.submit_project_review((select id from t_rev), 'changes_requested', (select jsonb_agg(x || '{"points": 99}') from jsonb_array_elements(tests.scores('mzansi-retail-sales-analysis', 50)) x), 'x', null, null, null, (select updated_at from t_rev))$$, 'scores above a criterion''s maximum are rejected');
select tests.denied($$select public.submit_project_review((select id from t_rev), 'changes_requested', (select jsonb_agg(x || '{"points": 2.5}') from jsonb_array_elements(tests.scores('mzansi-retail-sales-analysis', 50)) x), 'x', null, null, null, (select updated_at from t_rev))$$, 'fractional scores are rejected');
select tests.denied($$select public.submit_project_review((select id from t_rev), 'passed', tests.scores('mzansi-retail-sales-analysis', 60), 'x', null, null, null, (select updated_at from t_rev))$$, 'a pass below the stored pass mark is rejected');
select tests.denied($$select public.submit_project_review((select id from t_rev), 'changes_requested', tests.scores('mzansi-retail-sales-analysis', 60), '', null, null, null, (select updated_at from t_rev))$$, 'changes requested needs feedback');
select tests.ok((select (public.submit_project_review((select id from t_rev), 'changes_requested', tests.scores('mzansi-retail-sales-analysis', 60), 'Good start. Remove the duplicate rows.', 'Clear charts', 'Duplicates', 'Remove duplicates and resubmit', (select updated_at from t_rev)) ->> 'score_percent')::numeric = 60), 'the score is calculated from criterion points');
select tests.denied($$select public.submit_project_review((select id from t_rev), 'passed', tests.scores('mzansi-retail-sales-analysis', 90), 'x', null, null, null, (select updated_at from t_rev))$$, 'a second, conflicting review is rejected');
commit;

begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b7","role":"authenticated"}';
select tests.ok((select status = 'changes_requested' and points_awarded = 60 and points_available = 100 and feedback like 'Good start%' from public.project_submissions), 'the learner sees the outcome, score and feedback');
select tests.ok((select count(*) = 5 from public.project_review_scores), 'the learner sees per-criterion scores');
select tests.ok((select coalesce((select status::text from public.lesson_progress where lesson_id = (select lesson_id from public.projects where slug = 'mzansi-retail-sales-analysis')), 'none') <> 'completed'), 'changes requested leaves the project lesson incomplete');
select public.start_project_draft(tests.project('mzansi-retail-sales-analysis'));
select tests.ok((select insight_summary like 'Electronics%' and submission_number is null from public.project_submissions where status = 'draft'), 'a resubmission draft starts from the previous written answers');
select tests.ok((select count(*) = 0 from public.project_submission_files where submission_id = tests.sub(auth.uid(), 'draft')), 'submitted files stay with their version (the new draft starts empty)');
select tests.denied($$select public.submit_project(tests.sub(auth.uid(), 'draft'))$$, 'a required deliverable must be uploaded before submitting');
select tests.upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-retail-sales-analysis', 'workbook'), 'mzansi-v2.xlsx', 130000);
select tests.ok((select (public.submit_project(tests.sub(auth.uid(), 'draft')) ->> 'submission_number')::int = 2), 'the resubmission is submission #2');
select tests.ok((select count(*) = 2 and count(*) filter (where status = 'changes_requested') = 1 from public.project_submissions), 'submission history keeps the earlier version');
commit;

-- Review: pass completes the lesson ---------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select public.start_project_review(tests.sub('00000000-0000-0000-0000-0000000000b7', 'submitted'));
select tests.ok((select (public.submit_project_review(id, 'passed', tests.scores('mzansi-retail-sales-analysis', 85), 'Well done.', 'Clean data', null, 'Try Power BI next', updated_at) ->> 'status') = 'passed' from public.project_submissions where status = 'under_review'), 'a reviewer can pass a submission at or above the pass mark');
commit;
select tests.ok((select status = 'completed' from public.lesson_progress where user_id = '00000000-0000-0000-0000-0000000000b7' and lesson_id = (select lesson_id from public.projects where slug = 'mzansi-retail-sales-analysis')), 'passing a required project completes its lesson');
select tests.ok((select cp.completed_lessons = cp.total_lessons and cp.status = 'completed' from public.course_progress cp join public.courses c on c.id = cp.course_id where cp.user_id = '00000000-0000-0000-0000-0000000000b7' and c.slug = 'excel-for-data-analysis'), 'passing the project completes the Excel course');
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b7","role":"authenticated"}';
select tests.denied($$select public.start_project_draft(tests.project('mzansi-retail-sales-analysis'))$$, 'a passed project cannot be submitted again');
select public.save_project_reflection(tests.sub(auth.uid(), 'passed'), 'Cleaning took longer than the analysis.');
select tests.ok((select reflection like 'Cleaning%' from public.project_submissions where status = 'passed'), 'learners can add a reflection after passing');
commit;

-- Quinn: insight required, submission limit, not passed --------------------------------------------
update public.projects set insight_required = true, insight_min_chars = 40, max_submissions = 1 where slug = 'mzansi-retail-sales-analysis';
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b8","role":"authenticated"}';
select tests.denied($$select public.complete_lesson((select lesson_id from public.projects where slug = 'mzansi-retail-sales-analysis'))$$, 'project lessons cannot be completed manually');
select public.start_project_draft(tests.project('mzansi-retail-sales-analysis'));
select tests.upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-retail-sales-analysis', 'workbook'), 'quinn.xlsx', 9000);
select public.save_project_draft(tests.sub(auth.uid(), 'draft'), null, 'Too short');
select tests.denied($$select public.submit_project(tests.sub(auth.uid(), 'draft'))$$, 'a required insight summary must meet its minimum length');
select public.save_project_draft(tests.sub(auth.uid(), 'draft'), null, 'Sandton leads revenue; Polokwane falls sharply in the second half.');
select public.submit_project(tests.sub(auth.uid(), 'draft'));
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select public.start_project_review(tests.sub('00000000-0000-0000-0000-0000000000b8', 'submitted'));
select public.submit_project_review(id, 'not_passed', tests.scores('mzansi-retail-sales-analysis', 30), 'The analysis uses the uncleaned data.', null, null, 'Revisit cleaning', updated_at) from public.project_submissions where status = 'under_review';
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b8","role":"authenticated"}';
select tests.ok((select status = 'not_passed' and score_percent = 30 from public.project_submissions), 'a not-passed outcome is recorded');
select tests.denied($$select public.start_project_draft(tests.project('mzansi-retail-sales-analysis'))$$, 'the submission limit is enforced (drafts don''t count, submissions do)');
commit;
update public.projects set insight_required = false, insight_min_chars = 0, max_submissions = null where slug = 'mzansi-retail-sales-analysis';

-- Reviewers can't review their own work; optional projects don't block -----------------------------
insert into public.project_submissions (project_id, user_id, status, submission_number, submitted_at)
values (tests.project('mzansi-retail-sales-analysis'), '00000000-0000-0000-0000-0000000000ad', 'submitted', 1, now());
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select tests.denied($$select public.start_project_review(tests.sub(auth.uid(), 'submitted'))$$, 'reviewers cannot review their own submission');
commit;
update public.projects set required_for_completion = false where slug = 'ubuntu-logistics-operations-dashboard';
select tests.ok(not public.lesson_projects_satisfied('00000000-0000-0000-0000-0000000000b7', (select lesson_id from public.projects where slug = 'ubuntu-logistics-operations-dashboard')), 'an optional project lesson still needs a pass to complete');
update public.projects set required_for_completion = true where slug = 'ubuntu-logistics-operations-dashboard';
select tests.ok(public.lesson_projects_satisfied('00000000-0000-0000-0000-0000000000b7', (select lesson_id from public.projects where slug = 'mzansi-retail-sales-analysis')), 'a passed required project satisfies its lesson');

-- =============================================================================================
-- Phase 8: Data Analyst capstone (prerequisites, declaration, critical requirements, path completion)
-- =============================================================================================
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000ca', 'cass@example.test', '{"first_name":"Cass"}'),
  ('00000000-0000-0000-0000-0000000000cb', 'lee@example.test', '{"first_name":"Lee"}');
update public.profiles set onboarding_completed = true, onboarding_completed_at = now() where id in ('00000000-0000-0000-0000-0000000000ca', '00000000-0000-0000-0000-0000000000cb');
insert into public.enrolments (user_id, path_id) select u, p.id from public.learning_paths p, unnest(array['00000000-0000-0000-0000-0000000000ca', '00000000-0000-0000-0000-0000000000cb']::uuid[]) u where p.slug = 'data-analyst';
-- Cass has finished everything before the capstone (both practical projects included);
-- Lee has everything except the Power BI practical project.
insert into public.lesson_progress (user_id, lesson_id, status, completed_at)
select u, l.id, 'completed', now() - interval '1 day'
from public.lessons l join public.modules m on m.id = l.module_id join public.courses c on c.id = m.course_id,
     unnest(array['00000000-0000-0000-0000-0000000000ca', '00000000-0000-0000-0000-0000000000cb']::uuid[]) u
where l.status = 'published' and l.is_required and c.slug <> 'data-analyst-capstone'
  and not (u = '00000000-0000-0000-0000-0000000000cb' and l.slug = 'ubuntu-logistics-operations-dashboard');
select public.recalculate_course_progress(u, c.id) from public.courses c, unnest(array['00000000-0000-0000-0000-0000000000ca', '00000000-0000-0000-0000-0000000000cb']::uuid[]) u;
create or replace function tests.checks(p_slug text, p_met boolean, p_skip int default 0) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('requirement_id', id, 'met', p_met) order by sort_order), '[]') from public.project_critical_requirements
  where project_id = (select id from public.projects where slug = p_slug) and sort_order > p_skip $$;
create or replace function tests.points(p_slug text, p_points int[]) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('criterion_id', c.id, 'points', p_points[c.sort_order]) order by c.sort_order) from public.project_rubric_criteria c
  where c.project_id = (select id from public.projects where slug = p_slug) $$;
create or replace function tests.capstone_lesson() returns uuid language sql stable security definer set search_path = '' as $$
  select lesson_id from public.projects where slug = 'mzansi-commerce-capstone' $$;
create or replace function tests.path_status(p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select status::text from public.enrolments where user_id = p_user $$;
grant execute on all functions in schema tests to anon, authenticated;

select tests.ok((select sum(max_points) = 100 and count(*) = 6 from public.project_rubric_criteria where project_id = tests.project('mzansi-commerce-capstone')), 'capstone rubric: 6 criteria, 100 points');
select tests.ok((select pass_mark_percent = 70 and dataset_version = 'mzansi-commerce-capstone-v1' and declaration_text is not null and recommendations_required and level = 'intermediate'
                 from public.projects where slug = 'mzansi-commerce-capstone'), 'capstone configuration (pass mark, dataset version, declaration, level) is stored as data');
select tests.ok((select count(*) = 3 from public.project_deliverables where project_id = tests.project('mzansi-commerce-capstone') and is_required), 'capstone requires .xlsx, .sql and .pbix');
select tests.ok((select count(*) = 4 from public.course_prerequisites cp join public.courses c on c.id = cp.course_id where c.slug = 'data-analyst-capstone'), 'the capstone course requires all four earlier courses');
select tests.ok((select not is_required from public.lessons where slug = 'capstone-overview'), 'the capstone overview is optional; the capstone project is the requirement');

-- Locked learner (Power BI practical project not passed)
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000cb","role":"authenticated"}';
select tests.ok(not public.can_access_lesson(auth.uid(), tests.capstone_lesson()), 'the capstone is locked until the Power BI project is passed');
select tests.denied($$select public.start_project_draft(tests.project('mzansi-commerce-capstone'))$$, 'a locked learner cannot start the capstone through the API');
select tests.ok((select count(*) = 5 from public.project_critical_requirements where project_id = tests.project('mzansi-commerce-capstone')), 'learners can read the critical requirements before submitting');
select tests.ok((select count(*) = 0 from public.project_review_guides), 'learners cannot read the capstone reviewer guide');
select tests.denied($$insert into public.project_critical_requirements (project_id, title) values (tests.project('mzansi-commerce-capstone'), 'none')$$, 'learners cannot add critical requirements');
select tests.denied($$update public.projects set pass_mark_percent = 0 where slug = 'mzansi-commerce-capstone'$$, 'learners cannot change the pass mark', true);
commit;

-- Cass: draft, deliverables, declaration ---------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ca","role":"authenticated"}';
select tests.ok(public.can_access_lesson(auth.uid(), tests.capstone_lesson()), 'the capstone unlocks once every earlier course (and both practical projects) is complete');
select public.start_project_draft(tests.project('mzansi-commerce-capstone'));
select tests.ok((select dataset_version = 'mzansi-commerce-capstone-v1' from public.project_submissions where status = 'draft'), 'the draft records the dataset version');
select tests.ok(public.start_project_draft(tests.project('mzansi-commerce-capstone')) = tests.sub(auth.uid(), 'draft'), 'opening the capstone again doesn''t create another draft');
select tests.denied($$select public.submit_project(tests.sub(auth.uid(), 'draft'), true)$$, 'submission is blocked until the required files are uploaded');
select tests.denied($$select public.request_project_upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-commerce-capstone', 'sql'), 'analysis.exe', 100)$$, 'only .sql is accepted for the SQL deliverable');
select tests.denied($$select public.request_project_upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-commerce-capstone', 'sql'), 'analysis.sql', 1048577)$$, 'SQL files over 1 MB are rejected');
select tests.ok((select public.request_project_upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-commerce-capstone', 'sql'), 'analysis.sql', 2000) ->> 'mime_type' = 'text/plain'), 'a .sql file is accepted and stored as plain text');
select public.remove_project_file((select id from public.project_submission_files where extension = 'sql'));
select tests.upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-commerce-capstone', 'workbook'), 'prep.xlsx', 50000);
select tests.upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-commerce-capstone', 'sql'), 'analysis.sql', 4000);
select tests.denied($$select public.submit_project(tests.sub(auth.uid(), 'draft'), true)$$, 'the Power BI file is required');
select tests.upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-commerce-capstone', 'report'), 'commerce.pbix', 900000);
select tests.denied($$select public.submit_project(tests.sub(auth.uid(), 'draft'), true)$$, 'the management findings are required');
select public.save_project_draft(tests.sub(auth.uid(), 'draft'), null, repeat('Finding with evidence. ', 25), null);
select tests.denied($$select public.submit_project(tests.sub(auth.uid(), 'draft'), true)$$, 'recommendations are required');
select public.save_project_draft(tests.sub(auth.uid(), 'draft'), null, repeat('Finding with evidence. ', 25), repeat('Recommendation linked to a finding. ', 6));
select tests.denied($$select public.submit_project(tests.sub(auth.uid(), 'draft'))$$, 'the declaration is required');
select tests.denied($$select public.submit_project(tests.sub(auth.uid(), 'draft'), false)$$, 'a declined declaration blocks submission');
select tests.ok((select (public.submit_project(tests.sub(auth.uid(), 'draft'), true) ->> 'submission_number')::int = 1), 'the capstone is submitted with the declaration');
select tests.ok((select declaration_accepted_at is not null and declaration_text like 'I confirm%' from public.project_submissions where status = 'submitted'), 'the declaration text and time are stored with the submission');
select tests.ok((select (public.submit_project(tests.sub(auth.uid(), 'submitted'), true) ->> 'already_submitted')::boolean), 'repeating the submission is idempotent');
commit;
select tests.ok(tests.path_status('00000000-0000-0000-0000-0000000000ca') = 'active', 'a submitted capstone doesn''t complete the path');

-- Review 1: changes requested -------------------------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select public.start_project_review(tests.sub('00000000-0000-0000-0000-0000000000ca', 'submitted'));
commit;
select tests.ok(tests.path_status('00000000-0000-0000-0000-0000000000ca') = 'active', 'an under-review capstone doesn''t complete the path');
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select tests.denied($$select public.submit_project_review(id, 'passed', tests.scores('mzansi-commerce-capstone', 60), 'x', null, null, null, updated_at, tests.checks('mzansi-commerce-capstone', true)) from public.project_submissions where status = 'under_review'$$, 'a capstone below the pass mark cannot pass');
select tests.denied($$select public.submit_project_review(id, 'changes_requested', tests.scores('mzansi-commerce-capstone', 60), '', null, null, '', updated_at, '[]') from public.project_submissions where status = 'under_review'$$, 'changes requested needs feedback or required changes');
select tests.ok((select (public.submit_project_review(id, 'changes_requested', tests.scores('mzansi-commerce-capstone', 60), null, 'Clean model.', 'Returns analysis', 'Validate returns against sales and redo the return rate.', updated_at, tests.checks('mzansi-commerce-capstone', true, 3)) ->> 'score_percent')::numeric = 60 from public.project_submissions where status = 'under_review'), 'changes requested with required changes only (no overall feedback) is accepted');
commit;
select tests.ok(tests.path_status('00000000-0000-0000-0000-0000000000ca') = 'active'
  and coalesce((select status::text from public.lesson_progress where user_id = '00000000-0000-0000-0000-0000000000ca' and lesson_id = tests.capstone_lesson()), 'none') <> 'completed',
  'changes requested leaves the capstone and the path incomplete');
select tests.ok((select count(*) = 5 and count(*) filter (where met) = 2 from public.project_review_checks), 'every critical requirement check is recorded with the review');

-- Resubmission ------------------------------------------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ca","role":"authenticated"}';
select tests.ok((select count(*) = 5 from public.project_review_checks), 'the learner can see the critical requirement results');
select public.start_project_draft(tests.project('mzansi-commerce-capstone'));
select tests.ok((select recommendations like 'Recommendation%' and dataset_version = 'mzansi-commerce-capstone-v1' from public.project_submissions where status = 'draft'), 'the resubmission carries over findings, recommendations and the dataset version');
select tests.upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-commerce-capstone', 'workbook'), 'prep-v2.xlsx', 51000);
select tests.upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-commerce-capstone', 'sql'), 'analysis-v2.sql', 4100);
select tests.upload(tests.sub(auth.uid(), 'draft'), tests.deliverable('mzansi-commerce-capstone', 'report'), 'commerce-v2.pbix', 910000);
select tests.ok((select (public.submit_project(tests.sub(auth.uid(), 'draft'), true) ->> 'submission_number')::int = 2), 'the resubmission is #2');
commit;

-- Review 2: critical requirements, exact pass mark, path completion ------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select public.start_project_review(tests.sub('00000000-0000-0000-0000-0000000000ca', 'submitted'));
select tests.denied($$select public.submit_project_review(id, 'passed', tests.scores('mzansi-commerce-capstone', 90), 'x', null, null, null, updated_at) from public.project_submissions where status = 'under_review'$$, 'a pass needs every critical requirement confirmed, whatever the score');
select tests.denied($$select public.submit_project_review(id, 'passed', tests.scores('mzansi-commerce-capstone', 90), 'x', null, null, null, updated_at, tests.checks('mzansi-commerce-capstone', true, 1)) from public.project_submissions where status = 'under_review'$$, 'a missing critical requirement (no SQL analysis) blocks a pass at 90%');
select tests.denied($$select public.submit_project_review(id, 'passed', tests.scores('mzansi-commerce-capstone', 90), 'x', null, null, null, updated_at, tests.checks('mzansi-commerce-capstone', false)) from public.project_submissions where status = 'under_review'$$, 'critical requirements marked not met block a pass');
select tests.denied($$select public.submit_project_review(id, 'passed', tests.scores('mzansi-commerce-capstone', 90), 'x', null, null, null, updated_at, '[{"requirement_id":"00000000-0000-0000-0000-000000000001","met":true}]') from public.project_submissions where status = 'under_review'$$, 'checks for another project''s requirements are rejected');
select tests.ok((select public.submit_project_review(id, 'passed', tests.points('mzansi-commerce-capstone', array[11, 14, 14, 10, 14, 7]), 'Well done.', 'Strong SQL.', null, null, updated_at, tests.checks('mzansi-commerce-capstone', true)) ->> 'path_completed' = 'true' from public.project_submissions where status = 'under_review'), 'exactly 70% with every critical requirement met passes and completes the path');
commit;
select tests.ok((select status = 'completed' from public.lesson_progress where user_id = '00000000-0000-0000-0000-0000000000ca' and lesson_id = tests.capstone_lesson()), 'passing completes the capstone lesson');
select tests.ok((select cp.status = 'completed' from public.course_progress cp join public.courses c on c.id = cp.course_id where cp.user_id = '00000000-0000-0000-0000-0000000000ca' and c.slug = 'data-analyst-capstone'), 'the capstone course is complete (the optional overview doesn''t block it)');
select tests.ok((select status = 'completed' and completed_at is not null from public.enrolments where user_id = '00000000-0000-0000-0000-0000000000ca'), 'the Data Analyst path is completed with a completion time');
create temporary table t_path_done as select completed_at from public.enrolments where user_id = '00000000-0000-0000-0000-0000000000ca';
select public.recalculate_course_progress('00000000-0000-0000-0000-0000000000ca', id) from public.courses;
select tests.ok((select e.completed_at = t.completed_at from public.enrolments e, t_path_done t where e.user_id = '00000000-0000-0000-0000-0000000000ca'), 'recalculating again keeps the original path completion (idempotent)');
select tests.ok((select status = 'changes_requested' and score_percent = 60 from public.project_submissions where user_id = '00000000-0000-0000-0000-0000000000ca' and submission_number = 1), 'submission #1 keeps its own outcome and score');
select tests.ok((select count(*) = 5 from public.project_review_checks c join public.project_submissions s on s.id = c.submission_id where s.submission_number = 1 and s.user_id = '00000000-0000-0000-0000-0000000000ca'), 'submission #1 keeps its own critical requirement checks');
select tests.denied($$insert into public.project_submissions (project_id, user_id, status, submission_number) values (tests.project('mzansi-commerce-capstone'), '00000000-0000-0000-0000-0000000000ca', 'passed', 9)$$, 'a learner can never hold two passed capstone submissions');
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select tests.denied($$select public.submit_project_review(tests.sub('00000000-0000-0000-0000-0000000000ca', 'passed'), 'passed', tests.scores('mzansi-commerce-capstone', 100), 'x', null, null, null, now(), tests.checks('mzansi-commerce-capstone', true))$$, 'a repeated pass is refused (no duplicate completion)');
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000cb","role":"authenticated"}';
select tests.ok((select count(*) = 0 from public.project_review_checks), 'other learners cannot read capstone review checks');
select tests.denied($$insert into public.project_review_checks (submission_id, requirement_title, met) values (tests.sub('00000000-0000-0000-0000-0000000000ca', 'passed'), 'x', true)$$, 'learners cannot write review checks');
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ca","role":"authenticated"}';
select tests.denied($$select public.start_project_draft(tests.project('mzansi-commerce-capstone'))$$, 'a passed capstone cannot be reopened');
select public.save_project_reflection(tests.sub(auth.uid(), 'passed'), 'Validating returns taught me the most.');
select tests.ok((select reflection like 'Validating%' from public.project_submissions where status = 'passed'), 'learners can reflect on the passed capstone');
commit;

-- =============================================================================================
-- Phase 9: XP, levels, streaks, achievements, certificates
-- =============================================================================================
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e9', 'ria@example.test', '{"first_name":"Ria","last_name":"Rewards"}'),
  ('00000000-0000-0000-0000-0000000000ea', 'zed@example.test', '{"first_name":"Zed"}');
update public.profiles set onboarding_completed = true, onboarding_completed_at = now() where id in ('00000000-0000-0000-0000-0000000000e9', '00000000-0000-0000-0000-0000000000ea');
insert into public.enrolments (user_id, path_id) select u, p.id from public.learning_paths p, unnest(array['00000000-0000-0000-0000-0000000000e9', '00000000-0000-0000-0000-0000000000ea']::uuid[]) u where p.slug = 'data-analyst';
create or replace function tests.xp(p_user uuid) returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount), 0)::int from public.xp_transactions where user_id = p_user $$;
create or replace function tests.xp_for(p_user uuid, p_type text) returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount), 0)::int from public.xp_transactions where user_id = p_user and activity_type = p_type $$;
create or replace function tests.has_badge(p_user uuid, p_slug text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_achievements ua join public.achievements a on a.id = ua.achievement_id where ua.user_id = p_user and a.slug = p_slug) $$;
create or replace function tests.complete_at(p_user uuid, p_slug text, p_at timestamptz) returns void language sql security definer set search_path = '' as $$
  insert into public.lesson_progress (user_id, lesson_id, status, started_at, last_viewed_at, completed_at)
  select p_user, id, 'completed', p_at, p_at, p_at from public.lessons where slug = p_slug $$;
grant execute on all functions in schema tests to anon, authenticated;

-- Configuration ------------------------------------------------------------------------------------
select tests.ok((select count(*) = 8 and sum(xp_amount) = 2070 from public.xp_rules), 'XP rules are stored as configuration (8 activity types)');
select tests.ok((select count(*) = 10 and min(min_xp) = 0 and max(min_xp) = 7500 from public.xp_levels), '10 configured levels from 0 to 7,500 XP');
select tests.ok((select count(*) = 11 from public.achievements where status = 'published') and (select count(*) = 0 from public.achievements where status = 'published' and xp_reward <> 0), '11 data-driven achievements; achievements award no XP');
select tests.ok(public.level_for_xp(0) = 1 and public.level_for_xp(249) = 1 and public.level_for_xp(250) = 2 and public.level_for_xp(999) = 3 and public.level_for_xp(1000) = 4
  and public.level_for_xp(7500) = 10 and public.level_for_xp(250000) = 10 and public.level_for_xp(-50) = 1, 'levels change at exact thresholds, cap at level 10 and treat negative totals as level 1');

-- Lesson XP, configurable amount, duplicates --------------------------------------------------------------
update public.xp_rules set xp_amount = 25 where activity_type = 'lesson_completed' and path_id is null and course_id is null;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000e9","role":"authenticated"}';
select tests.ok((select total_xp = 0 and current_streak = 0 and achievements_earned = 0 from public.get_learning_summary()), 'a new learner has no XP, streak or achievements');
select public.complete_lesson(id) from public.lessons where slug = 'what-is-data-analysis';
select tests.ok(tests.xp(auth.uid()) = 25, 'completing a reading lesson awards the configured XP (rule changed to 25)');
select public.complete_lesson(id) from public.lessons where slug = 'what-is-data-analysis';
select public.start_lesson(id) from public.lessons where slug = 'what-is-data-analysis';
select public.sync_my_rewards();
select public.sync_my_rewards();
select tests.ok(tests.xp(auth.uid()) = 25 and (select count(*) = 1 from public.xp_transactions), 'repeat completion, revisits and repeated syncs award nothing more');
select tests.ok(tests.has_badge(auth.uid(), 'first-lesson'), 'First Steps is awarded from the completion record');
select tests.ok((select count(*) = 1 from public.reward_notifications where kind = 'xp') and (select count(*) = 1 from public.reward_notifications where kind = 'achievement'), 'one XP and one achievement notification');
select tests.ok(public.mark_reward_notifications_seen(array(select id from public.reward_notifications)) = 2, 'notifications can be marked seen');
select tests.ok((select count(*) = 0 from public.reward_notifications where seen_at is null) and public.mark_reward_notifications_seen(array(select id from public.reward_notifications)) = 0, 'seen notifications are not shown or marked again');
select public.start_lesson(id) from public.lessons where slug = 'what-does-a-data-analyst-do';
select tests.ok((select count(*) = 1 from public.learning_days), 'viewing a lesson is not qualifying activity');
-- Learners cannot write rewards
select tests.denied($$insert into public.xp_transactions (user_id, amount, source_type) values (auth.uid(), 1000, 'admin_adjustment')$$, 'learners cannot insert XP');
select tests.denied($$update public.xp_transactions set amount = 9999$$, 'learners cannot change XP amounts', true);
select tests.denied($$delete from public.xp_transactions$$, 'learners cannot delete XP transactions', true);
select tests.denied($$insert into public.reward_events (user_id, event_type, reference_id, occurred_at) values (auth.uid(), 'capstone_passed', gen_random_uuid(), now())$$, 'learners cannot create completion events');
select tests.denied($$update public.user_streaks set current_streak = 99, longest_streak = 99$$, 'learners cannot change their streak', true);
select tests.denied($$insert into public.user_streaks (user_id, current_streak) values (auth.uid(), 50)$$, 'learners cannot create streak records');
select tests.denied($$insert into public.learning_days (user_id, activity_date, first_at) values (auth.uid(), current_date - 1, now())$$, 'learners cannot add learning days');
select tests.denied($$insert into public.user_achievements (user_id, achievement_id) select auth.uid(), id from public.achievements where slug = 'data-analyst-graduate'$$, 'learners cannot award themselves a badge');
select tests.denied($$insert into public.user_achievements (user_id, achievement_id) select '00000000-0000-0000-0000-0000000000ea', id from public.achievements where slug = 'first-lesson'$$, 'learners cannot award another learner a badge');
select tests.denied($$update public.achievements set criteria = '{"type":"event_count","event":"lesson_completed","threshold":0}' where slug = 'data-analyst-graduate'$$, 'learners cannot change badge criteria', true);
select tests.denied($$update public.xp_rules set xp_amount = 100000$$, 'learners cannot change XP rules', true);
select tests.denied($$update public.xp_levels set min_xp = 0$$, 'learners cannot change level thresholds', true);
select tests.denied($$select public.rewards_sync(auth.uid(), false)$$, 'learners cannot call the internal reward processor');
select tests.denied($$select public.admin_adjust_xp(auth.uid(), 5000, 'I deserve it')$$, 'learners cannot adjust XP');
select tests.denied($$insert into public.certificates (user_id, path_id, certificate_number) select auth.uid(), id, 'TCC-DA-2026-FAKE' from public.learning_paths$$, 'learners cannot create certificates');
select tests.denied($$select public.issue_path_certificate(auth.uid(), (select id from public.learning_paths), null)$$, 'learners cannot issue a certificate before completing the path');
commit;
update public.xp_rules set xp_amount = 20 where activity_type = 'lesson_completed' and path_id is null and course_id is null;

-- Quiz XP: failed attempt, first pass, passing retake ----------------------------------------------
insert into public.lesson_progress (user_id, lesson_id, status, completed_at)
select '00000000-0000-0000-0000-0000000000e9', l.id, 'completed', now() from public.lessons l join public.modules m on m.id = l.module_id join public.courses c on c.id = m.course_id
where c.slug = 'data-fundamentals' and l.status = 'published' and l.is_required and l.completion_type = 'manual' and l.slug <> 'what-is-data-analysis'
on conflict (user_id, lesson_id) do update set status = 'completed', completed_at = excluded.completed_at;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000e9","role":"authenticated"}';
create temp table t_p9q1 as select public.start_assessment_attempt(id) as id from public.assessments where title = 'Data Fundamentals Knowledge Check';
select tests.answer((select id from t_p9q1), 'wrong');
select public.submit_assessment_attempt((select id from t_p9q1));
select tests.ok(tests.xp_for(auth.uid(), 'quiz_passed') = 0 and not tests.has_badge(auth.uid(), 'knowledge-seeker'), 'a failed quiz awards no XP or badge');
create temp table t_p9q2 as select public.start_assessment_attempt(id) as id from public.assessments where title = 'Data Fundamentals Knowledge Check';
select tests.answer((select id from t_p9q2), 'correct');
select public.submit_assessment_attempt((select id from t_p9q2));
select tests.ok(tests.xp_for(auth.uid(), 'quiz_passed') = 50 and tests.has_badge(auth.uid(), 'knowledge-seeker'), 'the first pass awards 50 XP and Knowledge Seeker');
create temp table t_p9q3 as select public.start_assessment_attempt(id) as id from public.assessments where title = 'Data Fundamentals Knowledge Check';
select tests.answer((select id from t_p9q3), 'correct');
select public.submit_assessment_attempt((select id from t_p9q3));
select tests.ok(tests.xp_for(auth.uid(), 'quiz_passed') = 50, 'a later passing retake awards no more quiz XP');
select tests.ok(tests.xp_for(auth.uid(), 'module_completed') = 150 and tests.xp_for(auth.uid(), 'course_completed') = 0, 'only the module whose required lessons and quiz are complete awards module XP (150)');
commit;
-- kpi-quiz is a test-only assessment lesson with no assessment behind it; complete it as a fixture.
insert into public.lesson_progress (user_id, lesson_id, status, completed_at)
select '00000000-0000-0000-0000-0000000000e9', id, 'completed', now() from public.lessons where slug = 'kpi-quiz'
on conflict (user_id, lesson_id) do update set status = 'completed', completed_at = excluded.completed_at;
select public.recalculate_course_progress('00000000-0000-0000-0000-0000000000e9', id) from public.courses where slug = 'data-fundamentals';
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000e9","role":"authenticated"}';
select tests.ok(tests.xp_for(auth.uid(), 'module_completed') = 300 and tests.xp_for(auth.uid(), 'course_completed') = 300,
  'completing both Data Fundamentals modules and the course awards 2×150 + 300 XP');
select tests.ok(tests.has_badge(auth.uid(), 'module-finisher') and tests.has_badge(auth.uid(), 'first-course'), 'Module Finisher and Course Finisher are awarded');
select tests.ok((select total_xp = tests.xp(auth.uid()) from public.get_learning_summary())
  and ((public.get_reward_summary() ->> 'total_xp')::int = tests.xp(auth.uid())), 'summary totals equal the ledger');
select tests.ok(not tests.has_badge(auth.uid(), 'excel-analyst') and not tests.has_badge(auth.uid(), 'data-analyst-graduate'), 'unearned achievements stay locked');
commit;

-- SQL challenges, projects, capstone (learners from earlier phases) ---------------------------------
select tests.ok((select bool_and(n = 1) from (select count(*) n from public.xp_transactions where activity_type = 'sql_challenge_passed' group by user_id, source_id) x)
  and (select count(*) > 0 from public.xp_transactions where activity_type = 'sql_challenge_passed'), 'each trusted SQL challenge pass awards XP exactly once per learner');
select tests.ok(tests.has_badge('00000000-0000-0000-0000-0000000000a1', 'query-explorer'), 'Query Explorer comes from a trusted challenge pass');
select tests.ok(not exists (select 1 from public.reward_events e join public.exercises x on x.id = e.reference_id
  where e.event_type = 'sql_challenge_passed' and not exists (select 1 from public.exercise_attempts a where a.user_id = e.user_id and a.exercise_id = x.id and a.passed)),
  'no challenge XP exists without a recorded trusted pass');
select tests.ok(tests.xp_for('00000000-0000-0000-0000-0000000000b7', 'project_passed') = 500 and tests.has_badge('00000000-0000-0000-0000-0000000000b7', 'excel-analyst'),
  'a reviewed pass of the Excel project awards 500 XP once (after an earlier changes-requested review) and Excel Analyst');
select tests.ok(tests.xp_for('00000000-0000-0000-0000-0000000000b8', 'project_passed') = 0 and not tests.has_badge('00000000-0000-0000-0000-0000000000b8', 'excel-analyst'),
  'a not-passed project awards no XP or badge');
select tests.ok(tests.xp_for('00000000-0000-0000-0000-0000000000ca', 'capstone_passed') = 1000 and tests.xp_for('00000000-0000-0000-0000-0000000000ca', 'project_passed') = 0,
  'the capstone pass awards 1,000 XP once (not project XP; nothing for submitted or changes-requested versions)');
select tests.ok(tests.has_badge('00000000-0000-0000-0000-0000000000ca', 'data-analyst-graduate'), 'Data Analyst Graduate follows path completion');
create temp table t_cass_xp as select tests.xp('00000000-0000-0000-0000-0000000000ca') as xp;
select public.rewards_sync('00000000-0000-0000-0000-0000000000ca', false) from generate_series(1, 3);
select public.recalculate_course_progress('00000000-0000-0000-0000-0000000000ca', id) from public.courses;
select tests.ok(tests.xp('00000000-0000-0000-0000-0000000000ca') = (select xp from t_cass_xp), 'repeated processing and progress recalculation never duplicate XP');
select tests.denied($$insert into public.reward_events (user_id, event_type, reference_id, occurred_at) select user_id, event_type, reference_id, now() from public.reward_events limit 1$$, 'a duplicate completion event is rejected by the database');
select tests.ok((select count(*) = 0 from public.reward_events where status <> 'processed'), 'every event across the suite was processed (no failures)');

-- Admin adjustment ----------------------------------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
create temp table t_p9adj as select public.admin_adjust_xp('00000000-0000-0000-0000-0000000000e9', -40, 'Correction: duplicated historical award') as id;
select tests.ok((select transaction_type = 'adjustment' and amount = -40 and created_by = auth.uid() and reason like 'Correction%' from public.xp_transactions where id = (select id from t_p9adj)), 'an admin adjustment is a new audited transaction');
select tests.denied($$select public.admin_adjust_xp('00000000-0000-0000-0000-0000000000e9', 10, '')$$, 'adjustments need a reason');
select public.admin_adjust_xp('00000000-0000-0000-0000-0000000000e9', 40, 'Reverse the correction', (select id from t_p9adj));
select tests.denied($$select public.admin_adjust_xp('00000000-0000-0000-0000-0000000000e9', 40, 'Reverse again', (select id from t_p9adj))$$, 'a transaction can only be reversed once');
commit;
select tests.ok(public.level_for_xp(tests.xp('00000000-0000-0000-0000-0000000000e9') - 10000) = 1, 'a large negative adjustment keeps the learner at level 1');

-- Streaks: controlled timestamps in Africa/Johannesburg (UTC+2) --------------------------------------
select tests.complete_at('00000000-0000-0000-0000-0000000000ea', 'what-is-data-analysis', '2026-03-02 08:00+00');      -- Mon
select tests.complete_at('00000000-0000-0000-0000-0000000000ea', 'what-does-a-data-analyst-do', '2026-03-03 07:00+00'); -- Tue
select tests.complete_at('00000000-0000-0000-0000-0000000000ea', 'understanding-datasets', '2026-03-03 15:00+00');      -- Tue again
select tests.complete_at('00000000-0000-0000-0000-0000000000ea', 'understanding-kpis', '2026-03-04 21:59+00');          -- Wed 23:59 SAST
select tests.complete_at('00000000-0000-0000-0000-0000000000ea', 'data-types', '2026-03-05 22:30+00');                  -- Fri 00:30 SAST (Thursday missed)
select tests.ok((select array_agg(activity_date order by activity_date) = array['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-06']::date[] from public.learning_days where user_id = '00000000-0000-0000-0000-0000000000ea'),
  'activity days use SAST (21:59 UTC Wed is Wednesday; 22:30 UTC Thu is Friday) and two activities on Tuesday count once');
select tests.ok((select current_streak = 1 and longest_streak = 1 from public.streak_state('00000000-0000-0000-0000-0000000000ea', '2026-03-02 12:00+00')), 'first qualifying day: streak 1');
select tests.ok((select current_streak = 3 from public.streak_state('00000000-0000-0000-0000-0000000000ea', '2026-03-05 10:00+00')), 'three consecutive days: streak 3 (still alive the next day)');
select tests.ok((select current_streak = 1 and longest_streak = 3 from public.streak_state('00000000-0000-0000-0000-0000000000ea', '2026-03-06 10:00+00')), 'after a missed day the streak restarts at 1; the longest is kept');
select tests.ok((select current_streak = 0 and longest_streak = 3 from public.streak_state('00000000-0000-0000-0000-0000000000ea', '2026-03-08 10:00+00')), 'a full missed day resets the current streak to 0');
select tests.ok((select current_streak = 1 from public.streak_state('00000000-0000-0000-0000-0000000000ea', '2026-03-05 22:10+00')), 'just after midnight SAST the new day is Friday');
select tests.ok(not tests.has_badge('00000000-0000-0000-0000-0000000000ea', 'streak-7'), 'a 3-day streak doesn''t earn Consistency Builder');
select tests.ok(tests.has_badge('00000000-0000-0000-0000-0000000000ea', 'consistent-learner'), 'three active days in one week earns Consistent Learner');
select tests.complete_at('00000000-0000-0000-0000-0000000000ea', s, '2026-04-01 08:00+00'::timestamptz + (n || ' days')::interval)
from unnest(array['structured-vs-unstructured-data', 'data-quality-basics', 'navigating-workbooks', 'formulas-and-references', 'lookups-with-xlookup', 'what-is-sql', 'the-power-bi-workflow']) with ordinality as x(s, n);
select tests.ok(tests.has_badge('00000000-0000-0000-0000-0000000000ea', 'streak-7') and (select longest_streak = 7 from public.streak_state('00000000-0000-0000-0000-0000000000ea', '2026-04-08 12:00+00')),
  'a seven-day streak earns Consistency Builder');
select tests.ok((select (ua.awarded_at at time zone 'Africa/Johannesburg')::date = '2026-04-08' from public.user_achievements ua join public.achievements a on a.id = ua.achievement_id
  where ua.user_id = '00000000-0000-0000-0000-0000000000ea' and a.slug = 'streak-7'), 'the badge is dated on the day the streak reached seven');
select public.rewards_sync('00000000-0000-0000-0000-0000000000ea', false);
select tests.ok((select count(*) = 1 from public.user_achievements ua join public.achievements a on a.id = ua.achievement_id where ua.user_id = '00000000-0000-0000-0000-0000000000ea' and a.slug = 'streak-7'), 'badges are never awarded twice');

-- Certificates -------------------------------------------------------------------------------------------
select tests.ok(not exists (select 1 from public.certificates where user_id = '00000000-0000-0000-0000-0000000000b7'), 'an incomplete path has no certificate');
update public.enrolments set status = 'completed', completed_at = now() where user_id = '00000000-0000-0000-0000-0000000000b8';
select tests.ok(not exists (select 1 from public.certificates where user_id = '00000000-0000-0000-0000-0000000000b8'),
  'a path flagged complete without the required courses, projects and capstone gets no certificate (eligibility is re-checked)');
select tests.ok(public.issue_path_certificate('00000000-0000-0000-0000-0000000000b8', (select id from public.learning_paths where slug = 'data-analyst'), null) is null, 'direct issuance for an ineligible learner returns nothing');
select tests.ok((select count(*) = 1 and bool_and(status = 'active' and holder_name = 'Cass' and path_title = 'Data Analyst'
                 and certificate_number ~ '^TCC-DA-[0-9]{4}-[0-9A-F]{10}$' and verification_code ~ '^[0-9a-f]{32}$'
                 and completed_at = (select completed_at from public.enrolments where user_id = '00000000-0000-0000-0000-0000000000ca'))
                 from public.certificates where user_id = '00000000-0000-0000-0000-0000000000ca'),
  'the capstone graduate has one active certificate with the name, path, completion date and a unique number');
select tests.ok(public.issue_path_certificate('00000000-0000-0000-0000-0000000000ca', (select id from public.learning_paths where slug = 'data-analyst'), null)
  = (select id from public.certificates where user_id = '00000000-0000-0000-0000-0000000000ca') and (select count(*) = 1 from public.certificates where user_id = '00000000-0000-0000-0000-0000000000ca'),
  'repeated issuance returns the same certificate');
update public.profiles set first_name = 'Cassandra' where id = '00000000-0000-0000-0000-0000000000ca';
select tests.ok((select holder_name = 'Cass' from public.certificates where user_id = '00000000-0000-0000-0000-0000000000ca'), 'the issued name is a snapshot (later profile changes don''t alter it)');
create temp table t_p9cert as select verification_code as code, id from public.certificates where user_id = '00000000-0000-0000-0000-0000000000ca';
grant select on t_p9cert to anon, authenticated;
begin;
set local role anon;
select tests.ok((select (public.verify_certificate(code) ->> 'status') = 'active' and (public.verify_certificate(code) ->> 'holder_name') = 'Cass' from t_p9cert), 'a valid certificate verifies publicly');
select tests.ok((select (select array_agg(k order by k) from jsonb_object_keys(public.verify_certificate(code)) k)
  = array['certificate_number', 'completed_at', 'holder_name', 'issued_at', 'issuer', 'path_title', 'revoked_at', 'status'] from t_p9cert), 'verification exposes only the approved fields (no email or profile data)');
select tests.ok(public.verify_certificate('00000000000000000000000000000000') is null and public.verify_certificate('not-a-code') is null and public.verify_certificate('') is null, 'unknown or malformed identifiers fail safely');
select tests.ok((select count(*) = 0 from public.certificates), 'anonymous visitors cannot list certificates');
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select tests.ok((select count(*) = 0 from public.certificates), 'learners cannot read other learners'' certificates');
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ca","role":"authenticated"}';
select tests.ok((select count(*) = 1 from public.certificates), 'learners can read their own certificate');
select tests.denied($$update public.certificates set holder_name = 'Someone Else'$$, 'learners cannot change the certificate name', true);
select tests.denied($$update public.certificates set status = 'revoked'$$, 'learners cannot change certificate status', true);
select tests.denied($$select public.revoke_certificate((select id from t_p9cert), 'testing')$$, 'learners cannot revoke certificates');
select tests.denied($$select public.reissue_certificate((select id from t_p9cert), 'Someone Else', 'testing')$$, 'learners cannot reissue certificates');
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
create temp table t_p9new as select public.reissue_certificate((select id from t_p9cert), 'Cassandra Tester', 'Legal name corrected at the learner''s request') as id;
select tests.ok((select status = 'superseded' and correction_reason like 'Legal name%' from public.certificates where id = (select id from t_p9cert))
  and (select status = 'active' and holder_name = 'Cassandra Tester' and replaces_certificate_id = (select id from t_p9cert) from public.certificates where id = (select id from t_p9new)),
  'a correction keeps the original (superseded, with reason) and issues a replacement');
select tests.denied($$select public.revoke_certificate((select id from t_p9new), '')$$, 'revocation needs a reason');
select public.revoke_certificate((select id from t_p9new), 'Issued in error during testing');
commit;
begin;
set local role anon;
select tests.ok((select public.verify_certificate(code) ->> 'status' = 'superseded' from t_p9cert), 'a superseded certificate no longer verifies as active');
commit;
select tests.ok((select public.verify_certificate(verification_code) ->> 'status' = 'revoked' and public.verify_certificate(verification_code) ->> 'revoked_at' is not null from public.certificates where id = (select id from t_p9new)), 'a revoked certificate verifies as revoked, not valid');
select tests.ok((select not (public.verify_certificate(verification_code) ? 'revocation_reason') from public.certificates where id = (select id from t_p9new)), 'the revocation reason is never public');

-- Backfill ---------------------------------------------------------------------------------------------------
create temp table t_p9before as select count(*) as n, coalesce(sum(amount), 0) as xp from public.xp_transactions;
select public.rewards_sync(id, true) from auth.users;
select tests.ok((select n = (select count(*) from public.xp_transactions) and xp = (select coalesce(sum(amount), 0) from public.xp_transactions) from t_p9before), 'running the backfill again creates no duplicate rewards');
delete from public.reward_events where user_id = '00000000-0000-0000-0000-0000000000a1';
delete from public.xp_transactions where user_id = '00000000-0000-0000-0000-0000000000a1';
delete from public.user_achievements where user_id = '00000000-0000-0000-0000-0000000000a1';
delete from public.reward_notifications where user_id = '00000000-0000-0000-0000-0000000000a1';
select public.rewards_sync('00000000-0000-0000-0000-0000000000a1', true);
select tests.ok((select count(*) > 0 and bool_and(is_backfill) from public.reward_events where user_id = '00000000-0000-0000-0000-0000000000a1')
  and (select count(*) = 0 from public.reward_notifications where user_id = '00000000-0000-0000-0000-0000000000a1'),
  'backfill rebuilds rewards from completion records, marked as backfill and without notifications');
select tests.ok((select bool_and(x.awarded_at = e.occurred_at) from public.xp_transactions x join public.reward_events e on e.id = x.reward_event_id where x.user_id = '00000000-0000-0000-0000-0000000000a1'),
  'backfilled XP keeps the historical completion time');

-- =============================================================================================
-- Phase 10: administration (roles, audit, publish validation, corrections, configuration)
-- =============================================================================================
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f2', 'lou10@example.test', '{"first_name":"Lou","last_name":"Learner"}'),
  ('00000000-0000-0000-0000-0000000000f3', 'rae10@example.test', '{"first_name":"Rae","last_name":"Reviewer"}');
update public.profiles set onboarding_completed = true, onboarding_completed_at = now() where id in ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000f3');
insert into public.enrolments (user_id, path_id) select '00000000-0000-0000-0000-0000000000f2', id from public.learning_paths where slug = 'data-analyst';
create temp table p10 (k text primary key, id uuid);
grant all on p10 to authenticated, anon;

-- Learners: no administration at all -------------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}';
select tests.ok((select count(*) = 0 from public.admin_audit_log), 'learners cannot read the audit log');
select tests.denied($$select public.admin_report()$$, 'learners cannot read admin reports');
select tests.ok((select count(*) = 0 from public.curriculum_issues()), 'learners get no curriculum diagnostics');
select tests.denied($$select public.entity_publish_problems('lesson', (select id from public.lessons limit 1))$$, 'learners cannot run publish validation');
select tests.denied($$insert into public.learning_paths (slug, title) values ('hacked', 'Hacked')$$, 'learners cannot create paths');
select tests.denied($$update public.lessons set title = 'Hacked'$$, 'learners cannot edit lessons', true);
select tests.denied($$select public.admin_set_user_role(auth.uid(), 'admin', true, 'I would like to be an admin please')$$, 'learners cannot grant themselves admin');
select tests.denied($$insert into public.user_roles (user_id, role_id) values (auth.uid(), 'reviewer')$$, 'learners cannot make themselves reviewers');
select tests.denied($$select public.admin_set_enrolment(auth.uid(), (select id from public.learning_paths limit 1), 'withdrawn', 'testing the function')$$, 'learners cannot change enrolments through the admin function');
select tests.denied($$select public.admin_correct_lesson_progress(auth.uid(), (select id from public.lessons where slug = 'data-types'), 'complete', 'I finished it, honest')$$, 'learners cannot correct progress');
select tests.denied($$select public.admin_award_achievement(auth.uid(), (select id from public.achievements where slug = 'data-analyst-graduate'), 'please award me this')$$, 'learners cannot award achievements');
select tests.denied($$select public.admin_reorder('lessons', array(select id from public.lessons where module_id = (select module_id from public.lessons limit 1)))$$, 'learners cannot reorder curriculum');
select tests.denied($$select public.admin_log_action('fake.entry', 'x', 'x', 'x')$$, 'learners cannot write audit entries');
select tests.denied($$update public.platform_settings set value = 'false' where key = 'enforce_prerequisites'$$, 'learners cannot change settings', true);
select tests.ok((select count(*) = 0 from public.project_submissions where user_id <> auth.uid()), 'learners cannot see the submission queue');
select tests.ok((select count(*) = 0 from public.exercise_solutions) and (select count(*) = 0 from public.assessment_question_keys), 'learners still cannot read answer keys or expected SQL results');
commit;

-- Roles: audited, reasoned, reviewer is limited --------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select tests.denied($$insert into public.user_roles (user_id, role_id) values ('00000000-0000-0000-0000-0000000000f3', 'reviewer')$$, 'even admins change roles only through the audited function');
select tests.denied($$select public.admin_set_user_role('00000000-0000-0000-0000-0000000000f3', 'reviewer', true, 'short')$$, 'role changes need a reason');
select public.admin_set_user_role('00000000-0000-0000-0000-0000000000f3', 'reviewer', true, 'Joining the review team for capstones');
select tests.ok((select actor_id = auth.uid() and action = 'role.granted' and entity_id = '00000000-0000-0000-0000-0000000000f3' and reason like 'Joining%'
                 and metadata -> 'new_roles' ? 'reviewer' and created_at is not null from public.admin_audit_log order by created_at desc limit 1), 'a role grant is audited with actor, entity, reason, previous and new roles');
select tests.denied($$select public.admin_set_user_role(auth.uid(), 'admin', false, 'Stepping down from admin role')$$, 'an admin cannot remove their own admin role');
select tests.denied($$select public.admin_set_user_role('00000000-0000-0000-0000-0000000000f3', 'learner', true, 'Learner role is not managed here')$$, 'only admin and reviewer roles are managed');
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f3","role":"authenticated"}';
select tests.ok(public.can_review_projects() and not public.is_admin(), 'a reviewer can review but is not an administrator');
select tests.ok((select count(*) > 0 from public.project_submissions where status <> 'draft'), 'reviewers see submitted work');
select tests.ok((select count(*) > 0 from public.profiles where id <> auth.uid()) and (select count(*) = 0 from public.profiles p where p.id <> auth.uid()
                 and not exists (select 1 from public.project_submissions s where s.user_id = p.id and s.status <> 'draft')), 'reviewers see the names of submitters only');
select tests.ok((select count(*) = 0 from public.admin_audit_log), 'reviewers cannot read the audit log');
select tests.denied($$update public.courses set title = 'Reviewer edit'$$, 'reviewers cannot edit curriculum', true);
select tests.denied($$select public.admin_report()$$, 'reviewers cannot read admin reports');
select tests.denied($$select public.admin_adjust_xp('00000000-0000-0000-0000-0000000000f2', 100, 'reviewer bonus')$$, 'reviewers cannot adjust XP');
select tests.denied($$select public.revoke_certificate((select id from public.certificates limit 1), 'reviewer revocation')$$, 'reviewers cannot revoke certificates');
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select public.admin_set_user_role('00000000-0000-0000-0000-0000000000f3', 'reviewer', false, 'Review rota finished for this term');
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f3","role":"authenticated"}';
select tests.ok(not public.can_review_projects() and (select count(*) = 0 from public.project_submissions), 'removing the role removes review access immediately');
commit;

-- Curriculum CRUD, prerequisites, publish validation ---------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
with x as (insert into public.learning_paths (slug, title, summary) values ('test-admin-path', 'Admin Test Path', 'A draft path') returning id) insert into p10 select 'path', id from x;
with x as (insert into public.courses (path_id, slug, title, sort_order) select id, 'admin-course-a', 'Admin Course A', 1 from p10 where k = 'path' returning id) insert into p10 select 'c1', id from x;
with x as (insert into public.courses (path_id, slug, title, sort_order) select id, 'admin-course-b', 'Admin Course B', 2 from p10 where k = 'path' returning id) insert into p10 select 'c2', id from x;
with x as (insert into public.modules (course_id, slug, title) select id, 'admin-module', 'Admin Module' from p10 where k = 'c1' returning id) insert into p10 select 'm1', id from x;
with x as (insert into public.lessons (module_id, slug, title) select id, 'admin-lesson', 'Admin Lesson' from p10 where k = 'm1' returning id) insert into p10 select 'l1', id from x;
with x as (insert into public.lessons (module_id, slug, title, sort_order) select id, 'admin-lesson-two', 'Admin Lesson Two', 2 from p10 where k = 'm1' returning id) insert into p10 select 'l2', id from x;
select tests.ok((select count(*) >= 6 from public.admin_audit_log where action like '%.created' and actor_id = auth.uid() and entity_id in (select id::text from p10)), 'creating curriculum is audited');
insert into public.course_prerequisites (course_id, required_course_id) select (select id from p10 where k = 'c2'), (select id from p10 where k = 'c1');
select tests.denied($$insert into public.course_prerequisites (course_id, required_course_id) select (select id from p10 where k = 'c1'), (select id from p10 where k = 'c2')$$, 'a circular prerequisite is rejected');
select tests.denied($$insert into public.course_prerequisites (course_id, required_course_id) select (select id from p10 where k = 'c1'), (select id from p10 where k = 'c1')$$, 'a course cannot require itself');
select tests.denied($$insert into public.course_prerequisites (course_id, required_course_id) select (select id from p10 where k = 'c1'), (select id from public.courses where slug = 'data-fundamentals')$$, 'prerequisites must be in the same path');
select tests.denied($$update public.lessons set status = 'published' where id = (select id from p10 where k = 'l1')$$, 'a lesson without content cannot be published');
update public.lessons set content = '[{"type":"image","src":"http://example.com/x.png","alt":""}]' where id = (select id from p10 where k = 'l1');
select tests.denied($$update public.lessons set status = 'published' where id = (select id from p10 where k = 'l1')$$, 'an invalid image block blocks publishing');
update public.lessons set content = '[{"type":"resources"}]' where id = (select id from p10 where k = 'l1');
select tests.denied($$update public.lessons set status = 'published' where id = (select id from p10 where k = 'l1')$$, 'a resources block without resources blocks publishing');
update public.lessons set content = '[{"type":"heading","text":"Intro"},{"type":"paragraph","text":"Hello **learners**."}]', completion_type = 'assessment' where id = (select id from p10 where k = 'l1');
select tests.denied($$update public.lessons set status = 'published' where id = (select id from p10 where k = 'l1')$$, 'assessment completion without a published assessment blocks publishing');
select tests.ok(array_to_string(public.entity_publish_problems('lesson', (select id from p10 where k = 'l1')), ' ') like '%no published assessment%', 'validation explains the problem');
update public.lessons set completion_type = 'manual' where id = (select id from p10 where k = 'l1');
select tests.ok(cardinality(public.entity_publish_problems('lesson', (select id from p10 where k = 'l1'))) = 0, 'a valid lesson has no problems');
update public.lessons set status = 'published' where id = (select id from p10 where k = 'l1');
select tests.ok((select action = 'lessons.published' from public.admin_audit_log where entity_id = (select id::text from p10 where k = 'l1') order by created_at desc limit 1), 'publishing is audited');
select tests.ok(exists (select 1 from public.curriculum_issues() where entity_id = (select id from p10 where k = 'l1') and problem like '%hidden from learners%'), 'a published lesson under a draft course is reported');
update public.lessons set title = 'Admin Lesson (edited)' where id = (select id from p10 where k = 'l1');
select tests.ok((select metadata -> 'changes' -> 'title' ->> 'to' = 'Admin Lesson (edited)' from public.admin_audit_log where action = 'lessons.updated' order by created_at desc limit 1), 'edits record what changed');
update public.lessons set content = '[{"type":"paragraph","text":"Changed body text."}]' where id = (select id from p10 where k = 'l1');
select tests.ok((select metadata -> 'changes' -> 'content' = '{"changed": true}' from public.admin_audit_log where action = 'lessons.updated' order by created_at desc limit 1), 'large content is logged as changed, not copied into the audit log');
select public.admin_reorder('lessons', array[(select id from p10 where k = 'l2'), (select id from p10 where k = 'l1')]);
select tests.ok((select sort_order from public.lessons where id = (select id from p10 where k = 'l2')) = 10 and (select sort_order from public.lessons where id = (select id from p10 where k = 'l1')) = 20, 'reordering renumbers siblings');
select tests.ok((select count(*) = 1 from public.admin_audit_log where action = 'lessons.reordered') and not exists (select 1 from public.admin_audit_log where action = 'lessons.updated' and metadata -> 'changes' ? 'sort_order'), 'a reorder writes one audit entry, not one per row');
select tests.denied($$select public.admin_reorder('lessons', array[(select id from p10 where k = 'l2')])$$, 'a partial reorder (stale list) is refused');
select tests.denied($$select public.admin_reorder('user_roles', array[gen_random_uuid()])$$, 'only curriculum lists can be reordered');
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}';
select tests.ok((select count(*) = 0 from public.learning_paths where slug = 'test-admin-path') and (select count(*) = 0 from public.lessons where slug = 'admin-lesson-two'), 'draft curriculum is hidden from learners');
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
update public.learning_paths set status = 'published' where id = (select id from p10 where k = 'path');
update public.courses set status = 'published' where id = (select id from p10 where k = 'c1');
update public.modules set status = 'published' where id = (select id from p10 where k = 'm1');
commit;
insert into public.enrolments (user_id, path_id) select '00000000-0000-0000-0000-0000000000f2', id from p10 where k = 'path';
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}';
select tests.ok((select count(*) = 1 from public.lessons where slug = 'admin-lesson') and (select count(*) = 0 from public.lessons where slug = 'admin-lesson-two'), 'published lessons become visible; drafts stay hidden');
select public.complete_lesson((select id from public.lessons where slug = 'admin-lesson'));
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select tests.denied($$delete from public.lessons where id = (select id from p10 where k = 'l1')$$, 'a published lesson cannot be deleted');
update public.lessons set status = 'archived' where id = (select id from p10 where k = 'l1');
select tests.denied($$delete from public.lessons where id = (select id from p10 where k = 'l1')$$, 'a lesson with learner history cannot be deleted, even archived');
select tests.denied($$delete from public.modules where id = (select id from p10 where k = 'm1')$$, 'a module with learner history cannot be deleted');
delete from public.lessons where id = (select id from p10 where k = 'l2');
select tests.ok(not exists (select 1 from public.lessons where id = (select id from p10 where k = 'l2')) and exists (select 1 from public.admin_audit_log where action = 'lessons.deleted'), 'an unused draft can be deleted (audited)');
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}';
select tests.ok((select count(*) = 0 from public.lessons where slug = 'admin-lesson') and (select count(*) = 1 from public.lesson_progress where lesson_id = (select id from p10 where k = 'l1')), 'an archived lesson is hidden while the learner''s history is kept');
commit;

-- Assessments, SQL challenges, datasets, projects --------------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select tests.denied($$insert into public.assessments (lesson_id, title, pass_mark_percent) select id, 'Bad pass mark', 150 from p10 where k = 'l1'$$, 'an invalid pass mark is rejected');
with x as (insert into public.assessments (lesson_id, title, pass_mark_percent) select id, 'Admin Quiz', 60 from p10 where k = 'l1' returning id) insert into p10 select 'a1', id from x;
select tests.denied($$update public.assessments set status = 'published' where id = (select id from p10 where k = 'a1')$$, 'an assessment without questions cannot be published');
with x as (insert into public.assessment_questions (assessment_id, question_type, prompt, points) select id, 'single_choice', 'Pick one', 1 from p10 where k = 'a1' returning id) insert into p10 select 'q1', id from x;
insert into public.assessment_question_options (question_id, option_text, sort_order) select id, t, n from p10, unnest(array['A', 'B']) with ordinality u(t, n) where k = 'q1';
insert into public.assessment_question_keys (question_id, correct_option_ids, accepted_answers) select id, array(select o.id from public.assessment_question_options o where o.question_id = p10.id), '{}' from p10 where k = 'q1';
select tests.denied($$update public.assessments set status = 'published' where id = (select id from p10 where k = 'a1')$$, 'a single-choice question with two correct answers blocks publishing');
update public.assessment_question_keys set correct_option_ids = array[(select o.id from public.assessment_question_options o where o.question_id = (select id from p10 where k = 'q1') and o.option_text = 'A')] where question_id = (select id from p10 where k = 'q1');
update public.assessments set status = 'published' where id = (select id from p10 where k = 'a1');
select tests.ok((select status = 'published' from public.assessments where id = (select id from p10 where k = 'a1')), 'a valid assessment publishes');
select tests.ok(exists (select 1 from public.admin_audit_log where action = 'assessment_question_keys.updated' and metadata -> 'changes' -> 'correct_option_ids' = '{"changed": true}'), 'answer-key edits are audited without copying the key');
-- Datasets in use
select tests.denied($$update public.sql_datasets set checksum = 'x' where slug = 'ubuntu-logistics'$$, 'a dataset version used by published challenges cannot be changed');
select tests.denied($$update public.sql_datasets set status = 'draft' where slug = 'ubuntu-logistics'$$, 'a dataset version used by published challenges cannot be withdrawn');
with x as (insert into public.exercises (lesson_id, title, slug, exercise_type, instructions, dataset_id)
  select (select id from public.lessons where slug = 'selecting-columns'), 'Admin challenge', 'admin-challenge', 'sql', '[{"type":"paragraph","text":"Do it"}]', (select id from public.sql_datasets where slug = 'ubuntu-logistics') returning id) insert into p10 select 'x1', id from x;
select tests.denied($$update public.exercises set status = 'published' where id = (select id from p10 where k = 'x1')$$, 'a challenge without a tested expected result cannot be published');
-- Projects
with x as (insert into public.projects (path_id, slug, title) select id, 'admin-project', 'Admin Project' from p10 where k = 'path' returning id) insert into p10 select 'pr', id from x;
select tests.denied($$update public.projects set status = 'published' where id = (select id from p10 where k = 'pr')$$, 'a project without brief, lesson, rubric or deliverables cannot be published');
select tests.ok(cardinality(public.entity_publish_problems('project', (select id from p10 where k = 'pr'))) >= 4, 'project validation lists each missing piece');
select tests.ok(cardinality(public.entity_publish_problems('project', (select id from public.projects where slug = 'mzansi-commerce-capstone'))) = 0, 'the seeded capstone passes validation');
select tests.ok((select count(*) = 4 from public.curriculum_issues() where title in ('Empty lesson', 'KPI quiz', 'Broken quiz', 'Empty quiz'))
  and exists (select 1 from public.curriculum_issues() where title = 'Empty lesson' and problem = 'The lesson has no content'), 'curriculum health reports the suite''s deliberately broken fixtures with specific messages');
select tests.ok(not exists (select 1 from public.curriculum_issues() i join public.lessons l on l.id = i.entity_id where l.slug in ('what-is-data-analysis', 'understanding-kpis', 'selecting-columns', 'mzansi-commerce-capstone')),
  'real seeded lessons have no issues');
commit;

-- Progress corrections, enrolments --------------------------------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select tests.denied($$insert into public.lesson_progress (user_id, lesson_id, status, completed_at) select '00000000-0000-0000-0000-0000000000f2', id, 'completed', now() from public.lessons where slug = 'data-types'$$, 'admins cannot write progress directly');
select tests.denied($$update public.enrolments set status = 'completed' where user_id = '00000000-0000-0000-0000-0000000000f2'$$, 'admins cannot set enrolments to completed directly', true);
select tests.denied($$select public.admin_correct_lesson_progress('00000000-0000-0000-0000-0000000000f2', (select id from public.lessons where slug = 'data-types'), 'complete', 'short')$$, 'a correction needs a reason');
select tests.denied($$select public.admin_correct_lesson_progress('00000000-0000-0000-0000-0000000000f2', (select id from public.lessons where slug = 'data-fundamentals-knowledge-check'), 'complete', 'Imported from the previous platform')$$, 'assessment lessons cannot be marked complete by correction');
create temp table t_corr as select public.admin_correct_lesson_progress('00000000-0000-0000-0000-0000000000f2', (select id from public.lessons where slug = 'data-types'), 'complete', 'Completed offline during the pilot workshop') as r;
select tests.ok((select status = 'completed' from public.lesson_progress where user_id = '00000000-0000-0000-0000-0000000000f2' and lesson_id = (select id from public.lessons where slug = 'data-types'))
  and (select (r ->> 'course_percent_after')::numeric > 0 from t_corr), 'a correction completes the lesson and recalculates the course');
select tests.ok((select action = 'progress.lesson_completed' and reason like 'Completed offline%' and metadata ->> 'previous_status' = 'not_started' from public.admin_audit_log order by created_at desc limit 1), 'the correction is audited with its reason');
select public.admin_correct_lesson_progress('00000000-0000-0000-0000-0000000000f2', (select id from public.lessons where slug = 'data-types'), 'reset', 'Completed by mistake in the pilot import');
select public.admin_correct_lesson_progress('00000000-0000-0000-0000-0000000000f2', (select id from public.lessons where slug = 'data-types'), 'complete', 'Confirmed complete after checking the pilot records');
select tests.ok((select count(*) = 1 from public.xp_transactions x join public.lessons l on l.id = x.source_id where x.user_id = '00000000-0000-0000-0000-0000000000f2' and l.slug = 'data-types'), 'correcting back and forth never awards XP twice');
create temp table t_cass as select public.admin_correct_lesson_progress('00000000-0000-0000-0000-0000000000ca', (select id from public.lessons where slug = 'data-types'), 'reset', 'Lesson was marked complete by a sync error') as r;
select tests.ok((select (r ->> 'enrolment_reopened')::boolean from t_cass) and (select e.status = 'active' and e.completed_at is null from public.enrolments e join public.learning_paths p on p.id = e.path_id where e.user_id = '00000000-0000-0000-0000-0000000000ca' and p.slug = 'data-analyst'),
  'resetting a lesson of a completed path reopens the enrolment');
select tests.denied($$select public.admin_set_enrolment('00000000-0000-0000-0000-0000000000f2', (select id from public.learning_paths where slug = 'data-analyst'), 'active', 'Enrol the learner again please')$$, 'a duplicate enrolment is refused');
create temp table t_prog as select count(*) n from public.lesson_progress where user_id = '00000000-0000-0000-0000-0000000000f2';
select public.admin_set_enrolment('00000000-0000-0000-0000-0000000000f2', (select id from public.learning_paths where slug = 'data-analyst'), 'withdrawn', 'Learner asked to pause their studies');
select tests.ok((select n from t_prog) = (select count(*) from public.lesson_progress where user_id = '00000000-0000-0000-0000-0000000000f2'), 'withdrawing an enrolment keeps all progress');
select public.admin_set_enrolment('00000000-0000-0000-0000-0000000000f2', (select id from public.learning_paths where slug = 'data-analyst'), 'active', 'Learner returned to their studies');
select tests.ok((select count(*) = 2 from public.admin_audit_log where action in ('enrolment.withdrawn', 'enrolment.active') and reason is not null), 'enrolment changes are audited');
select tests.denied($$select public.admin_set_enrolment('00000000-0000-0000-0000-0000000000f2', (select id from public.learning_paths where slug = 'data-analyst'), 'completed', 'Force completion of the path')$$, 'completion can only come from progress');
commit;

-- Rewards configuration --------------------------------------------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
create temp table t_xp as select count(*) n, sum(amount) s from public.xp_transactions where activity_type = 'lesson_completed';
update public.xp_rules set xp_amount = 25 where activity_type = 'lesson_completed' and path_id is null and course_id is null;
select tests.ok((select n = (select count(*) from public.xp_transactions where activity_type = 'lesson_completed') and s = (select sum(amount) from public.xp_transactions where activity_type = 'lesson_completed') from t_xp),
  'changing an XP rule leaves historical transactions unchanged');
select tests.ok((select metadata -> 'changes' -> 'xp_amount' = '{"from": 20, "to": 25}' from public.admin_audit_log where action = 'xp_rules.updated' order by created_at desc limit 1), 'XP rule changes are audited with old and new values');
update public.xp_rules set xp_amount = 20 where activity_type = 'lesson_completed' and path_id is null and course_id is null;
select public.admin_adjust_xp('00000000-0000-0000-0000-0000000000f2', -15, 'Correcting a duplicated pilot award');
select tests.ok((select action = 'xp.adjusted' and (metadata ->> 'amount')::int = -15 and reason like 'Correcting%' from public.admin_audit_log order by created_at desc limit 1), 'XP adjustments are audited');
select tests.denied($$update public.xp_levels set min_xp = 100 where level = 3$$, 'level thresholds must increase');
select tests.denied($$update public.xp_levels set min_xp = 10 where level = 1$$, 'level 1 must start at 0 XP');
select tests.denied($$delete from public.xp_levels where level = 5$$, 'levels cannot have gaps');
update public.xp_levels set title = 'Trailblazer' where level = 10;
insert into public.xp_levels (level, title, min_xp) values (11, 'Legend', 10000);
select tests.ok(public.level_for_xp(10000) = 11 and public.level_for_xp(9999) = 10, 'a valid new level works immediately');
delete from public.xp_levels where level = 11;
update public.xp_levels set title = 'Master Builder' where level = 10;
select public.admin_save_levels('[{"level":1,"title":"Explorer","min_xp":0},{"level":2,"title":"Learner","min_xp":300},{"level":3,"title":"Discoverer","min_xp":600}]');
select tests.ok((select count(*) = 3 from public.xp_levels) and public.level_for_xp(299) = 1 and public.level_for_xp(300) = 2, 'the level table can be replaced in one step');
select tests.ok((select count(*) = 1 from public.admin_audit_log where action = 'xp_levels.updated' and metadata ? 'before'), 'a level-table change writes one audit entry with before and after');
select tests.denied($$select public.admin_save_levels('[{"level":1,"title":"A","min_xp":0},{"level":2,"title":"B","min_xp":0}]')$$, 'a level table with equal thresholds is rejected');
select public.admin_save_levels((select jsonb_agg(jsonb_build_object('level', l, 'title', t, 'min_xp', m) order by l) from (values (1,'Explorer',0),(2,'Learner',250),(3,'Discoverer',600),(4,'Problem Solver',1000),(5,'Builder',1500),(6,'Practitioner',2200),(7,'Analyst',3000),(8,'Specialist',4000),(9,'Advanced Practitioner',5500),(10,'Master Builder',7500)) v(l,t,m)));
select tests.ok((select count(*) = 10 and max(min_xp) = 7500 from public.xp_levels), 'the original levels are restored');
select tests.denied($$insert into public.achievements (slug, title, criteria, category) values ('bad-code', 'Bad', '{"type":"sql","code":"select 1","threshold":1}', 'Learning')$$, 'achievement criteria cannot contain code');
select tests.denied($$insert into public.achievements (slug, title, criteria, category) values ('bad-event', 'Bad', '{"type":"event_count","event":"logged_in","threshold":1}', 'Learning')$$, 'only supported events can be counted');
select tests.denied($$insert into public.achievements (slug, title, criteria, category) values ('bad-threshold', 'Bad', '{"type":"streak_days","threshold":0}', 'Consistency')$$, 'thresholds must be in range');
insert into public.achievements (slug, title, description, criteria, category, status) values ('three-quizzes', 'Quiz Regular', 'Pass three quizzes.', '{"type":"event_count","event":"quiz_passed","threshold":3}', 'Assessments', 'draft');
select tests.ok(exists (select 1 from public.admin_audit_log where action = 'achievements.created' and entity_label = 'Quiz Regular'), 'achievement changes are audited');
select public.admin_revoke_achievement('00000000-0000-0000-0000-0000000000e9', (select id from public.achievements where slug = 'first-lesson'), 'Awarded during a test run in error');
commit;
select public.rewards_sync('00000000-0000-0000-0000-0000000000e9', false);
select tests.ok((select revoked_at is not null from public.user_achievements ua join public.achievements a on a.id = ua.achievement_id where ua.user_id = '00000000-0000-0000-0000-0000000000e9' and a.slug = 'first-lesson'),
  'a revoked achievement stays on record and is not re-awarded automatically');
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000e9","role":"authenticated"}';
create temp table t_ach as select (public.get_reward_summary() ->> 'achievements_earned')::int n;
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select public.admin_award_achievement('00000000-0000-0000-0000-0000000000e9', (select id from public.achievements where slug = 'first-lesson'), 'Restored after checking the records');
select tests.denied($$select public.admin_award_achievement('00000000-0000-0000-0000-0000000000e9', (select id from public.achievements where slug = 'first-lesson'), 'Award it a second time')$$, 'an achievement cannot be awarded twice');
commit;
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000e9","role":"authenticated"}';
select tests.ok((public.get_reward_summary() ->> 'achievements_earned')::int = (select n from t_ach) + 1, 'revoked awards don''t count; restored ones do');
commit;

-- Certificates, settings, report, audit immutability ----------------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
update public.platform_settings set value = '"The Code Corner Academy"' where key = 'certificate_issuer_name';
select tests.ok((select metadata -> 'changes' -> 'value' ->> 'to' = 'The Code Corner Academy' from public.admin_audit_log where action = 'platform_settings.updated' order by created_at desc limit 1), 'setting changes are audited with old and new values');
select tests.ok((select public.verify_certificate(verification_code) ->> 'issuer' = 'The Code Corner Academy' from public.certificates limit 1), 'the verification page uses the configured issuer');
update public.platform_settings set value = '"The Code Corner"' where key = 'certificate_issuer_name';
create temp table t_rep as select public.admin_report() r;
select tests.ok((select (r -> 'learners' ->> 'total')::int > 0 and r -> 'assessments' is not null and (r -> 'certificates' ->> 'superseded')::int >= 1
                 and (r -> 'curriculum' -> 'lessons' ->> 'published')::int > 0 from t_rep), 'the admin report returns learner, assessment, certificate and curriculum figures');
select tests.ok((select (r -> 'learners' ->> 'total')::int = (select count(*) from public.profiles where id not in (select user_id from public.user_roles where role_id in ('admin', 'reviewer'))) from t_rep),
  'learner totals exclude staff accounts');
select tests.denied($$update public.admin_audit_log set reason = 'rewritten'$$, 'admins cannot edit audit records', true);
select tests.denied($$delete from public.admin_audit_log$$, 'admins cannot delete audit records', true);
commit;
select tests.denied($$update public.admin_audit_log set reason = 'rewritten'$$, 'audit records cannot be changed even with direct database access');
select tests.denied($$delete from public.admin_audit_log$$, 'audit records cannot be deleted even with direct database access');
select tests.ok((select count(*) > 20 and bool_and(actor_id is not null and created_at is not null) from public.admin_audit_log), 'every audit entry has an actor and a timestamp');

-- Deleting a staff account keeps the records it made (adjustments, reviews) and the audit trail.
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000f4', 'tempadmin10@example.test', '{"first_name":"Tem","last_name":"Admin"}');
insert into public.user_roles (user_id, role_id) values ('00000000-0000-0000-0000-0000000000f4', 'admin');
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f4","role":"authenticated"}';
create temp table t_tmpadj as select public.admin_adjust_xp('00000000-0000-0000-0000-0000000000f2', 15, 'Bonus from a temporary admin') as id;
commit;
delete from auth.users where id = '00000000-0000-0000-0000-0000000000f4';
select tests.ok((select created_by is null and reason is not null from public.xp_transactions where id = (select id from t_tmpadj)), 'a deleted admin''s XP adjustment is kept with its reason');
select tests.ok(exists (select 1 from public.admin_audit_log where action = 'xp.adjusted' and actor_id = '00000000-0000-0000-0000-0000000000f4'), 'the audit trail still names the deleted admin');

-- =============================================================================================
-- Phase 11: production hardening
-- =============================================================================================
create or replace function tests.rl(p_key text, p_limit int, p_window int, p_at bigint default null, p_sig text default null) returns jsonb language sql as $$
  select public.rate_limit_hit(p_key, p_limit, p_window, coalesce(p_at, tests.now_s()),
    coalesce(p_sig, tests.sign(format('ratelimit|%s|%s|%s|%s', p_key, p_limit, p_window, coalesce(p_at, tests.now_s()))))) $$;
grant execute on function tests.rl(text, int, int, bigint, text) to anon, authenticated;
begin;
set local role anon;
select tests.ok((tests.rl(repeat('a', 64), 2, 60) ->> 'allowed')::boolean, 'rate limit: first request allowed');
select tests.ok((tests.rl(repeat('a', 64), 2, 60) ->> 'allowed')::boolean, 'rate limit: second request allowed');
select tests.ok(not (tests.rl(repeat('a', 64), 2, 60) ->> 'allowed')::boolean, 'rate limit: third request in the window refused');
select tests.ok((tests.rl(repeat('b', 64), 2, 60) ->> 'allowed')::boolean, 'rate limit: other keys are counted separately');
select tests.denied($$select public.rate_limit_hit(repeat('c', 64), 2, 60, tests.now_s(), 'forged')$$, 'rate limit: a forged signature is refused');
select tests.denied($$select tests.rl(repeat('c', 64), 2, 60, tests.now_s() - 600)$$, 'rate limit: a stale signed request is refused');
select tests.denied($$select tests.rl('not-a-hash', 2, 60)$$, 'rate limit: keys must be opaque hashes');
select tests.denied($$select * from private.rate_limits$$, 'rate limit counters are not readable');
commit;
update private.rate_limits set window_start = now() - interval '2 minutes' where key = repeat('a', 64);
select tests.ok((tests.rl(repeat('a', 64), 2, 60) ->> 'allowed')::boolean, 'rate limit: a new window starts after it expires');
select tests.ok((select count(*) = 0 from private.rate_limits where key !~ '^[0-9a-f]{64}$'), 'rate limit stores no raw identifiers');
create or replace function tests.rl_peek(p_key text, p_limit int, p_window int, p_sig text default null) returns jsonb language sql as $$
  select public.rate_limit_peek(p_key, p_limit, p_window, tests.now_s(),
    coalesce(p_sig, tests.sign(format('ratelimit-peek|%s|%s|%s|%s', p_key, p_limit, p_window, tests.now_s())))) $$;
select tests.ok((tests.rl_peek(repeat('d', 64), 2, 60) ->> 'allowed')::boolean, 'rate limit peek: a fresh key is allowed');
select tests.ok((select count(*) = 0 from private.rate_limits where key = repeat('d', 64)), 'rate limit peek records nothing');
select tests.rl(repeat('d', 64), 2, 60); select tests.rl(repeat('d', 64), 2, 60);
select tests.ok(not (tests.rl_peek(repeat('d', 64), 2, 60) ->> 'allowed')::boolean, 'rate limit peek: refused once the recorded failures reach the limit');
select tests.denied($$select tests.rl_peek(repeat('d', 64), 2, 60, tests.sign(format('ratelimit|%s|%s|%s|%s', repeat('d', 64), 2, 60, tests.now_s())))$$,
  'rate limit peek: a signature for another purpose is refused');

begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}';
select tests.denied($$select public.assessment_problems((select id from public.assessments limit 1))$$, 'learners cannot call the assessment validator directly');
select tests.denied($$select public.exercise_problems((select id from public.exercises limit 1))$$, 'learners cannot call the challenge validator directly');
select tests.denied($$select public.admin_export_learner_data(auth.uid(), 'I want my data please')$$, 'learners cannot use the admin data export');
select tests.ok(public.start_assessment_attempt((select id from public.assessments where status = 'published' and lesson_id in
  (select l.id from public.lessons l join public.modules m on m.id = l.module_id join public.courses c on c.id = m.course_id where c.slug = 'data-fundamentals') order by title limit 1)) is not null,
  'learners can still start quizzes (the validator runs inside the trusted function)');
commit;

begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
create temp table t_p11a (id uuid);
with x as (insert into public.assessments (lesson_id, title, status)
  values ((select id from public.lessons where slug = 'grouping-and-aggregation'), 'P11 empty quiz', 'draft') returning id)
insert into t_p11a select id from x;
select tests.denied($$update public.assessments set status = 'published' where id = (select id from t_p11a)$$, 'the publish check still blocks an empty quiz for admins');
select tests.denied($$select public.assert_assessment_publishable()$$, 'publish-check trigger functions are not callable through the API');
select tests.ok(cardinality(public.entity_publish_problems('assessment', (select id from t_p11a))) > 0, 'admins see the problems through entity_publish_problems');
select tests.ok(public.admin_adjust_xp('00000000-0000-0000-0000-0000000000f2', 15, 'Idempotency check', null, '00000000-0000-0000-0000-00000000aaaa')
  = public.admin_adjust_xp('00000000-0000-0000-0000-0000000000f2', 15, 'Idempotency check', null, '00000000-0000-0000-0000-00000000aaaa'),
  'a repeated XP adjustment request returns the original adjustment');
select tests.ok((select count(*) = 1 from public.xp_transactions where request_id = '00000000-0000-0000-0000-00000000aaaa'), 'a double-submitted XP adjustment is recorded once');
select tests.denied($$select public.admin_adjust_xp('00000000-0000-0000-0000-0000000000f2', 99, 'Reused request id', null, '00000000-0000-0000-0000-00000000aaaa')$$, 'a request id cannot be reused for a different adjustment');
select tests.denied($$select public.admin_export_learner_data('00000000-0000-0000-0000-0000000000f2', 'x')$$, 'data export needs a reason');
create temp table t_export as select public.admin_export_learner_data('00000000-0000-0000-0000-0000000000f2', 'Access request REF-001 received by email') d;
select tests.ok((select d ? 'profile' and d ? 'lesson_progress' and d ? 'assessment_attempts' and d ? 'sql_attempts' and d ? 'project_submissions'
  and d ? 'xp_transactions' and d ? 'achievements' and d ? 'certificates' and d -> 'account' ->> 'email' = 'lou10@example.test' from t_export),
  'the data export covers profile, account, progress, attempts, submissions, rewards and certificates');
select tests.ok((select not (d::text ilike '%revocation_reason%') from t_export), 'the export leaves out internal revocation notes');
select tests.ok(exists (select 1 from public.admin_audit_log where action = 'learner.data_exported' and entity_id = '00000000-0000-0000-0000-0000000000f2'), 'data exports are audited');
commit;
select tests.ok((select count(*) = 3 from public.platform_settings where key in ('privacy_policy_url', 'terms_url', 'deployment_environment')), 'legal link and environment settings exist');
select tests.ok((select value #>> '{}' = 'development' from public.platform_settings where key = 'deployment_environment'), 'new databases are marked development until configured');

\echo 'ALL RLS & PROGRESS TESTS PASSED'
