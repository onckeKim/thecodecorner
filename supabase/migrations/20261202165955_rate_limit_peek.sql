-- Phase 11: read-only rate-limit check, so a limit can count only FAILED attempts (e.g. sign-in
-- per account): the server peeks before acting and records a hit only when the attempt fails.
-- Same signed-request rules as rate_limit_hit, with its own "ratelimit-peek" purpose prefix.
create or replace function public.rate_limit_peek(p_key text, p_limit integer, p_window_seconds integer, p_issued_at bigint, p_signature text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_hits integer; v_start timestamptz; v_now timestamptz := clock_timestamp();
begin
  if p_limit is null or p_limit < 1 or p_limit > 100000 or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Invalid rate limit' using errcode = '22023';
  end if;
  perform private.verify_server_signature(format('ratelimit-peek|%s|%s|%s|%s', p_key, p_limit, p_window_seconds, p_issued_at), p_signature, p_issued_at);
  select hits, window_start into v_hits, v_start from private.rate_limits where key = p_key;
  if not found or v_start <= v_now - make_interval(secs => p_window_seconds) then
    return jsonb_build_object('allowed', true, 'retry_after', 0);
  end if;
  return jsonb_build_object(
    'allowed', v_hits < p_limit,
    'retry_after', greatest(0, ceil(extract(epoch from (v_start + make_interval(secs => p_window_seconds) - v_now))))::int);
end;
$$;
revoke execute on function public.rate_limit_peek(text, integer, integer, bigint, text) from public;
grant execute on function public.rate_limit_peek(text, integer, integer, bigint, text) to anon, authenticated;
