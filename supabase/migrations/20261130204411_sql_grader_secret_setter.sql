-- Lets an administrator set or rotate the SQL grading secret through the API (e.g. from a
-- deploy script reading SQL_GRADER_SECRET), so the secret never has to be pasted into SQL.
-- Write-only: there is no way to read the stored value back.
create or replace function public.set_sql_grader_secret(p_value text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only administrators can set the grading secret' using errcode = '42501';
  end if;
  if p_value is null or length(p_value) < 32 then
    raise exception 'The secret must be at least 32 characters' using errcode = '22023';
  end if;
  insert into private.server_secrets (name, value) values ('sql_grader', p_value)
  on conflict (name) do update set value = excluded.value, created_at = now();
end;
$$;
revoke execute on function public.set_sql_grader_secret(text) from public, anon;
grant execute on function public.set_sql_grader_secret(text) to authenticated;
