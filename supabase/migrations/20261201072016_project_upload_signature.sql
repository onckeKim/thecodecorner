-- =============================================================================
-- Phase 7 follow-up: upload confirmation must come from the app server.
--
-- The server checks each uploaded file's signature (magic bytes) before confirming it. The
-- database can't read file contents, so without this a learner could call
-- confirm_project_upload directly and skip that check. The confirmation is now HMAC-signed
-- with the same server secret as SQL grading (private.verify_server_signature): payload
-- 'project-upload|{file_id}|{user_id}|{issued_at}'. Called with the learner's session, so
-- ownership and draft checks are unchanged.
-- =============================================================================
drop function public.confirm_project_upload(uuid);

create or replace function public.confirm_project_upload(p_file_id uuid, p_issued_at bigint, p_signature text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_f    public.project_submission_files;
  v_d    public.project_deliverables;
  v_size bigint;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  perform private.verify_server_signature(format('project-upload|%s|%s|%s', p_file_id, v_user, p_issued_at), p_signature, p_issued_at);
  select * into v_f from public.project_submission_files where id = p_file_id;
  if not found then raise exception 'File not found' using errcode = 'P0002'; end if;
  perform public.own_draft(v_user, v_f.submission_id);
  select * into v_d from public.project_deliverables where id = v_f.deliverable_id;
  select (o.metadata ->> 'size')::bigint into v_size from storage.objects o
  where o.bucket_id = 'project-submissions' and o.name = v_f.storage_path;
  if v_size is null then raise exception 'The upload didn''t finish. Please try again' using errcode = '22023'; end if;
  if v_size > v_d.max_size_bytes then raise exception 'The file is too large' using errcode = '22023'; end if;
  update public.project_submission_files set upload_status = 'uploaded', size_bytes = v_size, uploaded_at = now() where id = p_file_id;
  return jsonb_build_object('file_id', p_file_id, 'size_bytes', v_size);
end;
$$;
revoke execute on function public.confirm_project_upload(uuid, bigint, text) from public, anon;
grant execute on function public.confirm_project_upload(uuid, bigint, text) to authenticated;
