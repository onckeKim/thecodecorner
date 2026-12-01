-- Covering index for the project_submission_files.extension foreign key (performance advisor).
create index if not exists project_submission_files_extension_idx on public.project_submission_files (extension);
