-- Student resumes. The student uploads one resume (PDF or Word, up to 4 MB);
-- the student, their teachers, their partner, placement, ops and founders can
-- open it. The file sits in a private storage bucket that no signed-in user can
-- reach directly: the app's server reads and writes it only after these rules
-- say yes, and hands out short-lived links.

create table public.student_resume (
  profile_id   uuid primary key references public.profile(id) on delete cascade,
  path         text not null check (path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|doc|docx)$'),
  file_name    text not null check (length(file_name) between 1 and 200),
  mime_type    text not null check (mime_type in ('application/pdf','application/msword',
                 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  size_bytes   integer not null check (size_bytes between 1 and 4194304),
  uploaded_at  timestamptz not null default now()
);
alter table public.student_resume enable row level security;
revoke insert, update, delete, truncate on public.student_resume from anon, authenticated;

-- Who may open a student's resume: the student, and staff, teachers, partners
-- and placement who can already see that student.
create policy read_student_resume on public.student_resume for select to authenticated using (
  profile_id = app.me()
  or (app.my_role() in ('ops','super_admin','teacher','partner','placement') and app.can_see_profile(profile_id)));

-- The student records their own new resume. Returns the old file's path so the
-- server can delete it, or null.
create function public.set_my_resume(p_path text, p_name text, p_mime text, p_size integer)
returns text language plpgsql security definer set search_path = '' as $$
declare v_me uuid := app.me(); v_old text;
begin
  if v_me is null or app.my_role() <> 'student' then
    raise exception 'Only a student can upload their own resume.' using errcode = '42501';
  end if;
  if split_part(p_path, '/', 1) <> v_me::text then
    raise exception 'That file is not yours.' using errcode = '42501';
  end if;
  select path into v_old from public.student_resume where profile_id = v_me;
  insert into public.student_resume (profile_id, path, file_name, mime_type, size_bytes)
  values (v_me, p_path, trim(p_name), p_mime, p_size)
  on conflict (profile_id) do update set path = excluded.path, file_name = excluded.file_name,
    mime_type = excluded.mime_type, size_bytes = excluded.size_bytes, uploaded_at = now();
  insert into public.audit_event (actor_id, action, entity, entity_id, before, after)
  values (v_me, 'resume.upload', 'student_resume', v_me::text,
    case when v_old is null then null else jsonb_build_object('path', v_old) end,
    jsonb_build_object('file', trim(p_name), 'bytes', p_size));
  return v_old;
end $$;

-- The student removes their resume. Returns the file's path so the server can delete it.
create function public.remove_my_resume() returns text
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := app.me(); v_old text;
begin
  if v_me is null or app.my_role() <> 'student' then
    raise exception 'Only a student can remove their own resume.' using errcode = '42501';
  end if;
  delete from public.student_resume where profile_id = v_me returning path into v_old;
  if v_old is not null then
    insert into public.audit_event (actor_id, action, entity, entity_id, before)
    values (v_me, 'resume.remove', 'student_resume', v_me::text, jsonb_build_object('path', v_old));
  end if;
  return v_old;
end $$;

revoke execute on function public.set_my_resume(text, text, text, integer), public.remove_my_resume() from public, anon;
grant execute on function public.set_my_resume(text, text, text, integer), public.remove_my_resume() to authenticated;

-- The private bucket (only where Supabase Storage exists; the local test database has none).
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('resumes', 'resumes', false, 4194304, array['application/pdf','application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
  end if;
end $$;
