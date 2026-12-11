-- 0001_core: organisations, programmes, batches, people, enrolments, settings,
-- audit and AI usage, with row-level security for every table.
--
-- Who sees what (PRD §4):
--   student    own record, own batch, the teachers of that batch
--   teacher    the batches they teach and the students in them
--   ops        everything            super_admin  everything
--   placement  every student (read), sets "placement ready"
--   partner    their own organisation's batches and students (read)
-- Anyone signed in without a profile (not invited) sees nothing.

create extension if not exists pgcrypto;

create type public.app_role as enum ('student','teacher','ops','placement','partner','super_admin');

-- ---------------------------------------------------------------- tables

create table public.partner_org (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (length(name) between 2 and 120),
  kind        text not null check (kind in ('tqc','nonprofit','college')),
  created_at  timestamptz not null default now()
);

create table public.programme (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z0-9-]{3,20}$'),
  title       text not null check (length(title) between 2 and 120),
  hours       int  not null check (hours between 1 and 2000),
  -- Modules in teaching order: [{ "title", "hours", "topics": [..] }]. Content is data (checklist G1).
  modules     jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now()
);

create table public.batch (
  id                   uuid primary key default gen_random_uuid(),
  partner_id           uuid not null references public.partner_org(id),
  programme_id         uuid not null references public.programme(id),
  name                 text not null check (length(name) between 2 and 120),
  starts_on            date not null,
  ends_on              date not null check (ends_on > starts_on),
  plan_cadence         text not null check (plan_cadence in ('weekly','monthly')),
  classroom_course_id  text check (classroom_course_id ~ '^[0-9]{6,20}$'),
  created_at           timestamptz not null default now()
);
create index batch_partner_idx on public.batch(partner_id);

-- A profile is both the person and their invitation: staff create it with an
-- email, and the first sign-in with that email links it to the login.
create table public.profile (
  id            uuid primary key default gen_random_uuid(),
  auth_user_id  uuid unique references auth.users(id) on delete set null,
  email         text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254),
  full_name     text not null check (length(full_name) between 1 and 120),
  role          public.app_role not null,
  partner_id    uuid references public.partner_org(id),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  -- Partner users must belong to an organisation.
  check (role <> 'partner' or partner_id is not null)
);
create unique index profile_email_key on public.profile (lower(email));
create index profile_partner_idx on public.profile(partner_id);

create table public.batch_teacher (
  batch_id    uuid not null references public.batch(id) on delete cascade,
  teacher_id  uuid not null references public.profile(id) on delete cascade,
  primary key (batch_id, teacher_id)
);
create index batch_teacher_teacher_idx on public.batch_teacher(teacher_id);

create table public.enrolment (
  id               uuid primary key default gen_random_uuid(),
  student_id       uuid not null references public.profile(id) on delete cascade,
  batch_id         uuid not null references public.batch(id),
  status           text not null default 'active' check (status in ('active','completed','dropped')),
  placement_ready  boolean not null default false,
  -- What drives the custom plan (PRD FR-PROF): degree, year, assessment, English level.
  background       jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now()
);
-- One partner and one batch at a time (PRD D3).
create unique index enrolment_one_active on public.enrolment(student_id) where status = 'active';
create index enrolment_batch_idx on public.enrolment(batch_id);

create table public.app_setting (
  key         text primary key check (key ~ '^[a-z0-9_.]{2,60}$'),
  value       jsonb not null,
  updated_by  uuid references public.profile(id),
  updated_at  timestamptz not null default now()
);

create table public.audit_event (
  id          bigint generated always as identity primary key,
  actor_id    uuid references public.profile(id),
  action      text not null,
  entity      text not null,
  entity_id   text,
  before      jsonb,
  after       jsonb,
  at          timestamptz not null default now()
);
create index audit_event_entity_idx on public.audit_event(entity, entity_id);

-- AI cost tracking (checklist A6/A7): one row per call; cost is worked out
-- when read, from the price table, so a price change never rewrites history by accident.
create table public.ai_price (
  id                      uuid primary key default gen_random_uuid(),
  provider                text not null,
  model                   text not null,
  input_per_mtok          numeric(12,4) not null check (input_per_mtok >= 0),
  output_per_mtok         numeric(12,4) not null check (output_per_mtok >= 0),
  cache_read_per_mtok     numeric(12,4) not null default 0 check (cache_read_per_mtok >= 0),
  currency                text not null default 'USD' check (currency in ('USD','INR')),
  effective_from          date not null,
  unique (provider, model, effective_from)
);

create table public.ai_usage (
  id              bigint generated always as identity primary key,
  at              timestamptz not null default now(),
  profile_id      uuid references public.profile(id) on delete set null,
  session_ref     text,
  job             text not null,            -- plan, tutor, interview_partner, interview_evaluate ...
  provider        text not null,
  model           text not null,
  prompt_version  text not null,
  input_tokens    int not null default 0,
  output_tokens   int not null default 0,
  cached_tokens   int not null default 0,
  latency_ms      int,
  attempts        int not null default 1,
  status          text not null default 'ok', -- ok | error:<code> | fallback
  purpose         text not null default 'live' check (purpose in ('live','test','eval','rescore'))
);
create index ai_usage_at_idx on public.ai_usage(at);
create index ai_usage_profile_idx on public.ai_usage(profile_id);

-- ---------------------------------------------------------------- helpers
-- Kept in a schema the API does not expose. SECURITY DEFINER so the policies
-- can look up the caller's role without recursing into profile's own policy.

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated;

create function app.me() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.profile where auth_user_id = auth.uid() and active
$$;

create function app.my_role() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select role from public.profile where auth_user_id = auth.uid() and active
$$;

create function app.my_partner() returns uuid
language sql stable security definer set search_path = '' as $$
  select partner_id from public.profile where auth_user_id = auth.uid() and active
$$;

create function app.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.my_role() in ('ops','super_admin'), false)
$$;

create function app.teaches(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.batch_teacher where batch_id = b and teacher_id = app.me())
$$;

create function app.my_batch() returns uuid
language sql stable security definer set search_path = '' as $$
  select batch_id from public.enrolment where student_id = app.me() and status = 'active'
$$;

-- May the caller see this batch?
create function app.can_see_batch(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case app.my_role()
    when 'ops' then true
    when 'super_admin' then true
    when 'placement' then true
    when 'teacher' then app.teaches(b)
    when 'partner' then exists (select 1 from public.batch where id = b and partner_id = app.my_partner())
    when 'student' then b = app.my_batch()
    else false
  end
$$;

-- May the caller see this person?
create function app.can_see_profile(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p = app.me() or case app.my_role()
    when 'ops' then true
    when 'super_admin' then true
    when 'placement' then exists (select 1 from public.profile where id = p and role = 'student')
    when 'teacher' then exists (
      select 1 from public.enrolment e
      join public.batch_teacher bt on bt.batch_id = e.batch_id
      where e.student_id = p and e.status = 'active' and bt.teacher_id = app.me())
    when 'partner' then exists (
      select 1 from public.enrolment e join public.batch b on b.id = e.batch_id
      where e.student_id = p and b.partner_id = app.my_partner())
    -- A student sees the teachers of their own batch.
    when 'student' then exists (
      select 1 from public.batch_teacher bt where bt.teacher_id = p and bt.batch_id = app.my_batch())
    else false
  end
$$;

revoke all on all functions in schema app from public;
grant execute on all functions in schema app to authenticated;

-- ---------------------------------------------------------------- linking logins to profiles

create function app.link_login() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profile set auth_user_id = new.id
   where lower(email) = lower(new.email) and auth_user_id is null;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.link_login();

-- A profile created after that person already signed in once links straight away.
create function app.link_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.auth_user_id is null then
    select id into new.auth_user_id from auth.users where lower(email) = lower(new.email);
  end if;
  return new;
end $$;

create trigger profile_link before insert on public.profile
  for each row execute function app.link_profile();

-- ---------------------------------------------------------------- row-level security

alter table public.partner_org   enable row level security;
alter table public.programme     enable row level security;
alter table public.batch         enable row level security;
alter table public.profile       enable row level security;
alter table public.batch_teacher enable row level security;
alter table public.enrolment     enable row level security;
alter table public.app_setting   enable row level security;
alter table public.audit_event   enable row level security;
alter table public.ai_price      enable row level security;
alter table public.ai_usage      enable row level security;

-- Organisation and programme names are not sensitive: any invited user may read them.
create policy read_partner_org on public.partner_org for select to authenticated using (app.my_role() is not null);
create policy staff_write_partner_org on public.partner_org for all to authenticated using (app.is_staff()) with check (app.is_staff());

create policy read_programme on public.programme for select to authenticated using (app.my_role() is not null);
create policy staff_write_programme on public.programme for all to authenticated using (app.is_staff()) with check (app.is_staff());

create policy read_batch on public.batch for select to authenticated using (app.can_see_batch(id));
create policy staff_write_batch on public.batch for all to authenticated using (app.is_staff()) with check (app.is_staff());

create policy read_profile on public.profile for select to authenticated using (app.can_see_profile(id));
create policy staff_write_profile on public.profile for all to authenticated using (app.is_staff()) with check (app.is_staff());

create policy read_batch_teacher on public.batch_teacher for select to authenticated using (app.can_see_batch(batch_id));
create policy staff_write_batch_teacher on public.batch_teacher for all to authenticated using (app.is_staff()) with check (app.is_staff());

create policy read_enrolment on public.enrolment for select to authenticated using (app.can_see_profile(student_id) and app.can_see_batch(batch_id));
create policy staff_write_enrolment on public.enrolment for all to authenticated using (app.is_staff()) with check (app.is_staff());

create policy read_setting on public.app_setting for select to authenticated using (app.my_role() is not null);
create policy staff_write_setting on public.app_setting for all to authenticated using (app.is_staff()) with check (app.is_staff());

create policy staff_read_audit on public.audit_event for select to authenticated using (app.is_staff());
-- No insert policy: audit rows are written only by SECURITY DEFINER functions.

create policy staff_read_price on public.ai_price for select to authenticated using (app.is_staff());
create policy admin_write_price on public.ai_price for all to authenticated
  using (app.my_role() = 'super_admin') with check (app.my_role() = 'super_admin');

create policy staff_read_usage on public.ai_usage for select to authenticated using (app.is_staff());
create policy own_insert_usage on public.ai_usage for insert to authenticated with check (profile_id = app.me());

-- The anonymous role never reads anything.
revoke all on all tables in schema public from anon;

-- ---------------------------------------------------------------- audited actions

-- Placement (and staff) mark a student as placement ready. Audited.
create function public.set_placement_ready(p_enrolment uuid, p_ready boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare old_value boolean;
begin
  if coalesce(app.my_role() not in ('placement','ops','super_admin'), true) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select placement_ready into old_value from public.enrolment where id = p_enrolment for update;
  if not found then raise exception 'no such enrolment' using errcode = 'P0002'; end if;
  update public.enrolment set placement_ready = p_ready where id = p_enrolment;
  insert into public.audit_event(actor_id, action, entity, entity_id, before, after)
  values (app.me(), 'set_placement_ready', 'enrolment', p_enrolment::text,
          jsonb_build_object('placement_ready', old_value), jsonb_build_object('placement_ready', p_ready));
end $$;
revoke all on function public.set_placement_ready(uuid, boolean) from public, anon;
grant execute on function public.set_placement_ready(uuid, boolean) to authenticated;

-- Staff change a setting. Audited, before and after.
create function public.update_setting(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare old_value jsonb;
begin
  if not app.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  select value into old_value from public.app_setting where key = p_key;
  insert into public.app_setting(key, value, updated_by, updated_at)
  values (p_key, p_value, app.me(), now())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_event(actor_id, action, entity, entity_id, before, after)
  values (app.me(), 'update_setting', 'app_setting', p_key, old_value, p_value);
end $$;
revoke all on function public.update_setting(text, jsonb) from public, anon;
grant execute on function public.update_setting(text, jsonb) to authenticated;
