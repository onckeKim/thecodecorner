-- Phase 11: production hardening.
--   1. Validation helpers are admin-only (learners could probe draft quiz/challenge ids).
--   2. Shared, server-signed rate limiting (works across serverless instances).
--   3. Idempotent XP adjustments (a double-submitted form records one adjustment).
--   4. Settings for public legal/support links and the deployment environment marker.
--   5. Learner data export for access requests (admin-only, audited).

-- 1. Validation helpers ---------------------------------------------------------------------------------
-- The publish triggers call these helpers; they now run as the function owner so the helpers no
-- longer need to be executable by signed-in users. Admin pages use entity_publish_problems().
alter function public.assert_assessment_publishable() security definer;
alter function public.assert_exercise_publishable() security definer;
revoke execute on function public.assessment_problems(uuid) from public, anon, authenticated;
revoke execute on function public.exercise_problems(uuid) from public, anon, authenticated;

-- 2. Rate limiting ----------------------------------------------------------------------------------------
-- Fixed-window counters keyed by an opaque hash computed on the server (no emails or IP
-- addresses are stored). Callable with the anon key, but every call must carry an HMAC made
-- with the server-only secret, so browsers can neither consume nor reset someone else's quota.
create table private.rate_limits (
  key          text primary key check (key ~ '^[0-9a-f]{64}$'),
  window_start timestamptz not null,
  hits         integer not null
);
alter table private.rate_limits enable row level security;

create or replace function public.rate_limit_hit(p_key text, p_limit integer, p_window_seconds integer, p_issued_at bigint, p_signature text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_hits integer;
  v_start timestamptz;
begin
  if p_limit is null or p_limit < 1 or p_limit > 100000 or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Invalid rate limit' using errcode = '22023';
  end if;
  perform private.verify_server_signature(format('ratelimit|%s|%s|%s|%s', p_key, p_limit, p_window_seconds, p_issued_at), p_signature, p_issued_at);

  insert into private.rate_limits as r (key, window_start, hits) values (p_key, v_now, 1)
  on conflict (key) do update set
    hits = case when r.window_start <= v_now - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
    window_start = case when r.window_start <= v_now - make_interval(secs => p_window_seconds) then v_now else r.window_start end
  returning hits, window_start into v_hits, v_start;

  -- Opportunistic clean-up of expired counters (keeps the table small without a scheduler).
  if random() < 0.01 then
    delete from private.rate_limits where window_start < v_now - interval '1 day';
  end if;

  return jsonb_build_object(
    'allowed', v_hits <= p_limit,
    'retry_after', greatest(0, ceil(extract(epoch from (v_start + make_interval(secs => p_window_seconds) - v_now))))::int);
end;
$$;
revoke execute on function public.rate_limit_hit(text, integer, integer, bigint, text) from public;
grant execute on function public.rate_limit_hit(text, integer, integer, bigint, text) to anon, authenticated;

-- 3. Idempotent XP adjustments ---------------------------------------------------------------------------
alter table public.xp_transactions add column request_id uuid;
create unique index xp_transactions_request_idx on public.xp_transactions (request_id) where request_id is not null;

drop function public.admin_adjust_xp(uuid, integer, text, uuid);
create function public.admin_adjust_xp(p_user_id uuid, p_amount integer, p_reason text, p_reverses uuid default null, p_request_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid; v_rev public.xp_transactions; v_total integer; v_existing public.xp_transactions;
begin
  if not public.is_admin() then raise exception 'Only administrators can adjust XP' using errcode = '42501'; end if;
  -- A repeated request (double click, retried network call) returns the original adjustment.
  if p_request_id is not null then
    select * into v_existing from public.xp_transactions where request_id = p_request_id;
    if found then
      if v_existing.user_id <> p_user_id or v_existing.amount <> p_amount or v_existing.created_by is distinct from auth.uid() then
        raise exception 'That request was already used for a different adjustment' using errcode = '22023';
      end if;
      return v_existing.id;
    end if;
  end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 100000 then raise exception 'Invalid amount' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'A reason is required' using errcode = '22023'; end if;
  if not exists (select 1 from auth.users where id = p_user_id) then raise exception 'Learner not found' using errcode = 'P0002'; end if;
  if p_reverses is not null then
    select * into v_rev from public.xp_transactions where id = p_reverses and user_id = p_user_id;
    if not found then raise exception 'Transaction to reverse not found' using errcode = 'P0002'; end if;
    if exists (select 1 from public.xp_transactions where reverses_transaction_id = p_reverses) then
      raise exception 'That transaction has already been reversed' using errcode = '22023';
    end if;
  end if;
  insert into public.xp_transactions (user_id, amount, source_type, description, transaction_type, reason, reverses_transaction_id, created_by, activity_type, request_id)
  values (p_user_id, p_amount, 'admin_adjustment', 'Adjustment: ' || btrim(p_reason), 'adjustment', btrim(p_reason), p_reverses, auth.uid(), 'adjustment', p_request_id)
  returning id into v_id;
  select coalesce(sum(amount), 0) into v_total from public.xp_transactions where user_id = p_user_id;
  perform public.write_audit('xp.adjusted', 'xp_transactions', v_id::text,
    (select coalesce(nullif(btrim(concat_ws(' ', first_name, last_name)), ''), display_name) from public.profiles where id = p_user_id), btrim(p_reason),
    jsonb_build_object('learner_id', p_user_id, 'amount', p_amount, 'reverses', p_reverses, 'new_total', v_total));
  return v_id;
end;
$$;
revoke execute on function public.admin_adjust_xp(uuid, integer, text, uuid, uuid) from public, anon;
grant execute on function public.admin_adjust_xp(uuid, integer, text, uuid, uuid) to authenticated;

-- 4. Settings -----------------------------------------------------------------------------------------------
insert into public.platform_settings (key, value, description) values
  ('privacy_policy_url', '""'::jsonb, 'Public Privacy Policy page (https). Shown in the footer and at registration once set.'),
  ('terms_url', '""'::jsonb, 'Public Terms of Use page (https). Shown in the footer and at registration once set.'),
  ('deployment_environment', '"development"'::jsonb, 'development, staging or production. Development scripts refuse to run when this is production.')
on conflict (key) do nothing;

-- 5. Learner data export (access requests) --------------------------------------------------------------------
create or replace function public.admin_export_learner_data(p_user_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v jsonb;
begin
  if not public.is_admin() then raise exception 'Only administrators can export learner data' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'A reason is required' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then raise exception 'Learner not found' using errcode = 'P0002'; end if;

  select jsonb_build_object(
    'exported_at', now(),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = p_user_id),
    'account', (select jsonb_build_object('email', u.email, 'created_at', u.created_at, 'email_confirmed_at', u.email_confirmed_at, 'last_sign_in_at', u.last_sign_in_at)
                from auth.users u where u.id = p_user_id),
    'roles', (select coalesce(jsonb_agg(role_id), '[]') from public.user_roles where user_id = p_user_id),
    'preferences', (select to_jsonb(x) from public.learner_preferences x where x.user_id = p_user_id),
    'tools', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.learner_tools x where x.user_id = p_user_id),
    'enrolments', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.enrolments x where x.user_id = p_user_id),
    'lesson_progress', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.lesson_progress x where x.user_id = p_user_id),
    'course_progress', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.course_progress x where x.user_id = p_user_id),
    'assessment_attempts', (select coalesce(jsonb_agg(to_jsonb(a) || jsonb_build_object('answers',
        (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from public.assessment_attempt_questions q where q.attempt_id = a.id))), '[]')
      from public.assessment_attempts a where a.user_id = p_user_id),
    'sql_attempts', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.exercise_attempts x where x.user_id = p_user_id),
    'hint_reveals', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.exercise_hint_reveals x where x.user_id = p_user_id),
    'project_submissions', (select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object(
        'files', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'original_filename', f.original_filename, 'size_bytes', f.size_bytes, 'uploaded_at', f.uploaded_at, 'storage_path', f.storage_path)), '[]')
                  from public.project_submission_files f where f.submission_id = s.id),
        'scores', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.project_review_scores r where r.submission_id = s.id),
        'checks', (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from public.project_review_checks c where c.submission_id = s.id))), '[]')
      from public.project_submissions s where s.user_id = p_user_id),
    'xp_transactions', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.xp_transactions x where x.user_id = p_user_id),
    'achievements', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.user_achievements x where x.user_id = p_user_id),
    'learning_days', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.learning_days x where x.user_id = p_user_id),
    'certificates', (select coalesce(jsonb_agg(to_jsonb(x) - 'revocation_reason'), '[]') from public.certificates x where x.user_id = p_user_id)
  ) into v;

  perform public.write_audit('learner.data_exported', 'profiles', p_user_id::text,
    (select coalesce(nullif(btrim(concat_ws(' ', first_name, last_name)), ''), display_name) from public.profiles where id = p_user_id),
    btrim(p_reason), '{}'::jsonb);
  return v;
end;
$$;
revoke execute on function public.admin_export_learner_data(uuid, text) from public, anon;
grant execute on function public.admin_export_learner_data(uuid, text) to authenticated;
