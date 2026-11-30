-- lesson_assessments_satisfied() takes any user id; it is only needed inside the database
-- (finalize_assessment_attempt), so learners must not be able to call it.
revoke execute on function public.lesson_assessments_satisfied(uuid, uuid) from public, anon, authenticated;
