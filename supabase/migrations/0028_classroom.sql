-- 0028: read-only Google Classroom sync (PRD §6.6, FR-GC-1..6).
--
-- A teacher (or ops, a founder, a partner admin) connects their own Google
-- account with read-only Classroom scopes, picks the class that belongs to a
-- batch, and Mera Safar copies the roster, assignments, submission states and
-- marks into coursework/submission (source 'classroom'). Nothing is written
-- back to Classroom.
--
-- Google refresh tokens live in the `private` schema, which the app's API does
-- not expose: only the server, with the service key, reads them.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.google_grant (
  profile_id    uuid primary key references public.profile(id) on delete cascade,
  google_email  text not null check (length(google_email) <= 254),
  refresh_token text not null,
  scopes        text not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
revoke all on private.google_grant from public, anon, authenticated;

-- Which Classroom class a batch reads from, and how the last sync went.
create table public.classroom_sync (
  batch_id       uuid primary key references public.batch(id) on delete cascade,
  connected_by   uuid not null references public.profile(id),
  google_email   text not null check (length(google_email) <= 254),
  course_id      text check (course_id ~ '^[0-9]{6,20}$'),
  course_name    text check (length(course_name) <= 200),
  last_synced_at timestamptz,
  last_status    text check (last_status in ('ok', 'error')),
  last_message   text check (length(last_message) <= 500),
  counts         jsonb not null default '{}'::jsonb,
  updated_at     timestamptz not null default now()
);

-- Classroom students whose email matches nobody in the batch (FR-GC-6).
create table public.classroom_unmatched (
  batch_id   uuid not null references public.batch(id) on delete cascade,
  email      text not null check (length(email) <= 254),
  name       text check (length(name) <= 200),
  seen_at    timestamptz not null default now(),
  primary key (batch_id, email)
);

alter table public.classroom_sync enable row level security;
alter table public.classroom_unmatched enable row level security;
-- The people who may manage the batch see its Classroom status. Students don't.
create policy see_classroom_sync on public.classroom_sync for select to authenticated using (app.can_edit_batch(batch_id));
create policy see_classroom_unmatched on public.classroom_unmatched for select to authenticated using (app.can_edit_batch(batch_id));
-- Written only by the server with the service key (the sync): no write rights for users at all.
revoke insert, update, delete, truncate on public.classroom_sync, public.classroom_unmatched from anon, authenticated;

-- The app asks this before starting a connection for a batch.
create function public.can_manage_classroom(p_batch uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.my_role() in ('teacher', 'ops', 'super_admin', 'partner') and app.can_edit_batch(p_batch)
$$;
revoke all on function public.can_manage_classroom(uuid) from public, anon;
grant execute on function public.can_manage_classroom(uuid) to authenticated;

-- Token access for the server only (service key). Users can't call these.
create function public.classroom_save_grant(p_profile uuid, p_email text, p_refresh text, p_scopes text) returns void
language sql security definer set search_path = '' as $$
  insert into private.google_grant (profile_id, google_email, refresh_token, scopes)
  values (p_profile, p_email, p_refresh, p_scopes)
  on conflict (profile_id) do update set google_email = excluded.google_email, refresh_token = excluded.refresh_token,
    scopes = excluded.scopes, updated_at = now()
$$;
create function public.classroom_get_grant(p_profile uuid) returns table (google_email text, refresh_token text)
language sql stable security definer set search_path = '' as $$
  select google_email, refresh_token from private.google_grant where profile_id = p_profile
$$;
create function public.classroom_drop_grant(p_profile uuid) returns void
language sql security definer set search_path = '' as $$
  delete from private.google_grant where profile_id = p_profile
$$;
revoke all on function public.classroom_save_grant(uuid, text, text, text), public.classroom_get_grant(uuid),
  public.classroom_drop_grant(uuid) from public, anon, authenticated;
grant execute on function public.classroom_save_grant(uuid, text, text, text), public.classroom_get_grant(uuid),
  public.classroom_drop_grant(uuid) to service_role;
