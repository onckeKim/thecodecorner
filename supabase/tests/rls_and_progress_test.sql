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
select tests.ok((select count(*) = 18 from public.lessons), 'anon sees the 18 published lessons');
select tests.ok((select count(*) = 0 from public.lessons where status = 'draft'), 'anon cannot see draft lessons');
select tests.ok((select count(*) = 0 from public.profiles), 'anon cannot read profiles');
select tests.ok((select count(*) = 0 from public.quiz_question_keys), 'anon cannot read quiz answer keys');
select tests.ok((select count(*) = 0 from public.quizzes), 'quizzes require sign-in');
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
select tests.ok((select total_xp = 0 and lessons_completed = 1 and achievements_earned = 0 from public.get_learning_summary()), 'Phase 4: completion awards no XP or achievements (later phase)');
select tests.ok((select completed_lessons = 1 and total_lessons = 7 and status = 'in_progress' from public.course_progress), 'course progress counts published required lessons only');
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
where c.slug = 'data-fundamentals' order by m.sort_order, l.sort_order;
select tests.ok((select cp.status = 'completed' and cp.percent_complete = 100 from public.course_progress cp join public.courses c on c.id = cp.course_id where c.slug = 'data-fundamentals'), 'Data Fundamentals is complete');
select tests.ok((select not (public.complete_lesson(id) ->> 'already_completed')::boolean from public.lessons where slug = 'navigating-workbooks'), 'Excel unlocks once its prerequisite is complete');
select tests.ok((select count(*) = 0 from public.user_achievements) and (select count(*) = 0 from public.xp_transactions), 'no achievements or XP are awarded in Phase 4');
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

-- Project submissions
insert into public.project_submissions (project_id, status, submission_url, notes, feedback, score)
select id, 'submitted', 'https://github.com/bob/retail', 'My project', 'Great job!', 100 from public.projects limit 1;
select tests.ok((select feedback is null and score is null and submitted_at is not null from public.project_submissions), 'learners cannot set their own feedback or score');
select tests.denied($$update public.project_submissions set status = 'approved'$$, 'Bob cannot approve his own submission', true);
select tests.denied($$insert into public.project_submissions (project_id, status) select id, 'approved' from public.projects limit 1$$, 'Bob cannot create an approved submission');
commit;

-- Storage ---------------------------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
insert into storage.objects (bucket_id, name) values ('project-submissions', '00000000-0000-0000-0000-00000000000b/report.pdf');
select tests.denied($$insert into storage.objects (bucket_id, name) values ('project-submissions', '00000000-0000-0000-0000-00000000000a/report.pdf')$$, 'Bob cannot upload into Alice''s folder');
select tests.denied($$insert into storage.objects (bucket_id, name) values ('learning-resources', 'lesson.pdf')$$, 'learners cannot upload learning resources');
commit;

-- Admin ------------------------------------------------------------------------------------
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}';
select tests.ok(public.is_admin(), 'admin is recognised');
select tests.ok((select count(*) = 19 from public.lessons), 'admin sees draft lessons too');
select tests.ok((select count(*) = 3 from public.quiz_question_keys), 'admin can read answer keys');
select tests.ok((select count(*) = 3 from public.profiles), 'admin can list all profiles');
update public.lessons set status = 'published' where slug = 'grouping-and-aggregation';
select tests.ok((select published_at is not null from public.lessons where slug = 'grouping-and-aggregation'), 'publishing stamps published_at');
update public.lessons set status = 'draft' where slug = 'grouping-and-aggregation';
select tests.ok((select not (public.complete_lesson(id) ->> 'already_completed')::boolean from public.lessons where slug = 'filtering-data-with-where'), 'admins bypass locks and enrolment for testing');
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
select tests.ok((select count(*) = 7 from public.course_lesson_ids((select id from public.courses where slug = 'data-fundamentals'))), 'optional lessons are excluded from course totals');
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

\echo 'ALL RLS & PROGRESS TESTS PASSED'
