-- Removes the release-gate accounts and everything they created (staging / development only).
-- Storage objects the suite uploaded are removed by the suite itself (as their owner) when it
-- finishes; check with:
--   select name from storage.objects where bucket_id = 'project-submissions'
--     and owner in (select id from auth.users where email like 'gate-%@thecodecorner.test');
delete from public.project_submissions where user_id in (select id from auth.users where email like 'gate-%@thecodecorner.test');
delete from auth.users where email like 'gate-%@thecodecorner.test';
