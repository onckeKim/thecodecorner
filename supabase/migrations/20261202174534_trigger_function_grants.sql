-- Phase 11: the publish-check trigger functions run as their owner (production_hardening), so they
-- must not be callable through the API. Triggers don't need EXECUTE at fire time.
revoke execute on function public.assert_assessment_publishable() from public, anon, authenticated;
revoke execute on function public.assert_exercise_publishable() from public, anon, authenticated;
