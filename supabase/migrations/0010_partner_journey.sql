-- 0010_partner_journey: partners with contacts and addresses, two kinds of
-- teacher (TQC and partner), partner admins and viewers, batch editing with a
-- class timetable, content links and announcements, and a batch end date that
-- moves with holidays (journey plan of 11 Dec 2026).
--
-- Who may change what:
--   founder (super_admin), ops   any partner, batch, teacher, student
--   partner admin                their own organisation only (not its type, not archiving it)
--   partner viewer               reads only
--   teacher                      their own batches: students, attendance, content, announcements
-- Every write goes through an audited function below; direct table writes are
-- narrowed to super admin, as 0006 did for profile.

-- ---------------------------------------------------------------- columns

alter table public.partner_org
  add column active       boolean not null default true,
  add column address_line text check (length(address_line) <= 200),
  add column city         text check (length(city) <= 80),
  add column state        text check (length(state) <= 80),
  add column pin          text check (pin ~ '^[1-9][0-9]{5}$'),
  add column updated_at   timestamptz not null default now();

alter table public.profile
  add column partner_level text check (partner_level in ('admin','viewer')),
  add column updated_at    timestamptz not null default now();
-- Partner users default to admin; everyone else has no level.
create function app.default_partner_level() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.partner_level := case when new.role = 'partner' then coalesce(new.partner_level, 'admin') end;
  return new;
end $$;
create trigger profile_partner_level before insert or update of role, partner_level on public.profile
  for each row execute function app.default_partner_level();
update public.profile set partner_level = 'admin' where role = 'partner';
alter table public.profile add constraint partner_has_level check (role <> 'partner' or partner_level is not null);

alter table public.batch
  add column archived         boolean not null default false,
  add column planned_ends_on  date,
  add column updated_at       timestamptz not null default now();
update public.batch set planned_ends_on = ends_on;
alter table public.batch alter column planned_ends_on set not null;
create function app.default_planned_end() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.planned_ends_on := coalesce(new.planned_ends_on, new.ends_on);
  return new;
end $$;
create trigger batch_planned_end before insert on public.batch
  for each row execute function app.default_planned_end();

alter table public.batch_teacher add column is_lead boolean not null default false;
create unique index batch_one_lead on public.batch_teacher(batch_id) where is_lead;
-- Existing batches: the first teacher becomes lead.
update public.batch_teacher bt set is_lead = true
 where (bt.batch_id, bt.teacher_id) in (
   select distinct on (batch_id) batch_id, teacher_id from public.batch_teacher order by batch_id, teacher_id);

-- TQC-wide holidays: a break with no partner, batch or student applies to every batch.
alter table public.plan_break add column is_tqc boolean not null default false;
do $$ declare c text; begin
  for c in select conname from pg_constraint
            where conrelid = 'public.plan_break'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%num_nonnulls%' loop
    execute format('alter table public.plan_break drop constraint %I', c);
  end loop;
end $$;
alter table public.plan_break add constraint plan_break_scope check (
  (is_tqc and num_nonnulls(partner_id, batch_id, student_id) = 0)
  or (not is_tqc and num_nonnulls(partner_id, batch_id, student_id) = 1));

-- ---------------------------------------------------------------- new tables

create table public.partner_contact (
  id            uuid primary key default gen_random_uuid(),
  partner_id    uuid not null references public.partner_org(id) on delete cascade,
  name          text not null check (length(name) between 1 and 120),
  role_title    text check (length(role_title) <= 80),
  phone         text check (phone ~ '^\+91[6-9][0-9]{9}$'),
  email         text check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254),
  is_primary    boolean not null default false,
  notes         text check (length(notes) <= 1000),
  address_line  text check (length(address_line) <= 200),
  city          text check (length(city) <= 80),
  state         text check (length(state) <= 80),
  pin           text check (pin ~ '^[1-9][0-9]{5}$'),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index partner_contact_partner_idx on public.partner_contact(partner_id);
create unique index partner_contact_one_primary on public.partner_contact(partner_id) where is_primary and active;

-- Kept apart from profile: students can read their teacher's profile row, never this.
create table public.staff_detail (
  profile_id     uuid primary key references public.profile(id) on delete cascade,
  phone          text check (phone ~ '^\+91[6-9][0-9]{9}$'),
  qualification  text check (length(qualification) <= 200),
  notes          text check (length(notes) <= 1000),
  address_line   text check (length(address_line) <= 200),
  city           text check (length(city) <= 80),
  state          text check (length(state) <= 80),
  pin            text check (pin ~ '^[1-9][0-9]{5}$'),
  updated_at     timestamptz not null default now(),
  updated_by     uuid references public.profile(id)
);

-- TQC teachers serving a partner. Partner teachers belong to their home partner (profile.partner_id).
create table public.partner_teacher (
  partner_id  uuid not null references public.partner_org(id) on delete cascade,
  teacher_id  uuid not null references public.profile(id) on delete cascade,
  primary key (partner_id, teacher_id)
);

create table public.batch_class_slot (
  id          uuid primary key default gen_random_uuid(),
  batch_id    uuid not null references public.batch(id) on delete cascade,
  weekday     int  not null check (weekday between 1 and 7),   -- 1 = Monday
  start_time  time not null,
  end_time    time not null,
  check (end_time > start_time)
);
create index batch_class_slot_batch_idx on public.batch_class_slot(batch_id);

create table public.batch_resource (
  id          uuid primary key default gen_random_uuid(),
  batch_id    uuid not null references public.batch(id) on delete cascade,
  kind        text not null check (kind in ('classroom','drive','video','other')),
  title       text not null check (length(title) between 1 and 120),
  url         text not null check (url ~ '^https://[^\s]+$' and length(url) between 12 and 500),
  sort        int  not null default 0,
  active      boolean not null default true,
  created_by  uuid references public.profile(id),
  created_at  timestamptz not null default now(),
  check (kind <> 'classroom' or url ~ '^https://classroom\.google\.com/')
);
create index batch_resource_batch_idx on public.batch_resource(batch_id) where active;
create unique index batch_one_classroom on public.batch_resource(batch_id) where kind = 'classroom' and active;

create table public.announcement (
  id          uuid primary key default gen_random_uuid(),
  batch_id    uuid not null references public.batch(id) on delete cascade,
  title       text not null check (length(title) between 3 and 120),
  body        text check (length(body) <= 600),
  posted_by   uuid references public.profile(id),
  created_at  timestamptz not null default now()
);
create index announcement_batch_idx on public.announcement(batch_id, created_at desc);

-- ---------------------------------------------------------------- helpers

create function app.tqc_org() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.partner_org where kind = 'tqc' order by created_at limit 1
$$;

create function app.is_founder() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.my_role() = 'super_admin', false)
$$;

create function app.my_partner_level() returns text
language sql stable security definer set search_path = '' as $$
  select partner_level from public.profile where auth_user_id = auth.uid() and active
$$;

create function app.batch_partner(b uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select partner_id from public.batch where id = b
$$;

-- Ops and founders manage every partner; a partner admin manages their own.
create function app.manages_partner(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_staff()
      or (app.my_role() = 'partner' and app.my_partner() = p and app.my_partner_level() = 'admin')
$$;

-- A TQC teacher has no home partner, or the TQC organisation as home.
create function app.is_tqc_teacher(t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profile where id = t and role = 'teacher'
                  and (partner_id is null or partner_id = app.tqc_org()))
$$;

-- May this teacher teach this batch? Their home partner's batches, or as a TQC
-- teacher linked to that partner (TQC's own batches may use any TQC teacher).
create function app.teacher_available(b uuid, t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profile p, public.batch bt
     where p.id = t and bt.id = b and p.role = 'teacher' and p.active
       and (p.partner_id = bt.partner_id
            or (app.is_tqc_teacher(t) and (bt.partner_id = app.tqc_org()
                 or exists (select 1 from public.partner_teacher pt where pt.partner_id = bt.partner_id and pt.teacher_id = t)))))
$$;

-- Partner admins now edit their own batches (students, attendance, plan, content).
create or replace function app.can_edit_batch(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_staff() or app.teaches(b) or app.manages_partner(app.batch_partner(b))
$$;

-- Partner users also see their own organisation's people: their teachers
-- (home or linked), and the other partner users of their organisation.
create or replace function app.can_see_profile(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p = app.me() or case app.my_role()
    when 'ops' then true
    when 'super_admin' then true
    when 'placement' then exists (select 1 from public.profile where id = p and role = 'student')
    when 'teacher' then exists (
      select 1 from public.enrolment e
      join public.batch_teacher bt on bt.batch_id = e.batch_id
      where e.student_id = p and e.status in ('active','pending') and bt.teacher_id = app.me())
    when 'partner' then exists (
      select 1 from public.enrolment e join public.batch b on b.id = e.batch_id
      where e.student_id = p and b.partner_id = app.my_partner())
      or exists (select 1 from public.profile x where x.id = p and x.partner_id = app.my_partner()
                  and x.role in ('teacher','partner'))
      or exists (select 1 from public.partner_teacher pt where pt.teacher_id = p and pt.partner_id = app.my_partner())
    when 'student' then exists (
      select 1 from public.batch_teacher bt where bt.teacher_id = p and bt.batch_id = app.my_batch())
    else false
  end
$$;

-- May the caller read a staff member's phone, qualification and address?
-- Notes are founders' and ops' only (handled in the read function below).
create function app.can_see_staff_detail(t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_staff() or t = app.me()
      or (app.my_role() = 'partner' and app.can_see_profile(t)
          and exists (select 1 from public.profile where id = t and role in ('teacher','partner')))
$$;

-- Indian mobile numbers in one form: +91 and ten digits. Anything else is refused.
create function app.norm_phone(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare d text := regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g');
begin
  if d = '' then return null; end if;
  if length(d) = 12 and left(d, 2) = '91' then d := right(d, 10);
  elsif length(d) = 11 and left(d, 1) = '0' then d := right(d, 10); end if;
  if d !~ '^[6-9][0-9]{9}$' then
    raise exception 'Enter a 10-digit Indian mobile number.' using errcode = 'P0001';
  end if;
  return '+91' || d;
end $$;

create function app.notify_batch_students(b uuid, p_kind text, p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notification (profile_id, kind, title, body, link)
  select e.student_id, p_kind, p_title, p_body, p_link
    from public.enrolment e where e.batch_id = b and e.status = 'active'
$$;

create function app.audit(p_action text, p_entity text, p_id text, p_before jsonb, p_after jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_event(actor_id, action, entity, entity_id, before, after)
  values (app.me(), p_action, p_entity, p_id, p_before, p_after)
$$;

-- The batch end moves by the days of holidays and exam breaks (TQC-wide,
-- partner or batch) that fall inside its planned run. Student breaks don't move it.
create function app.recompute_batch_end(b uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.batch; v_days int; v_new date;
begin
  select * into v from public.batch where id = b;
  if not found then return; end if;
  select count(distinct d)::int into v_days
    from generate_series(v.starts_on, v.planned_ends_on, interval '1 day') d
   where exists (select 1 from public.plan_break pb
                  where d::date between pb.starts_on and pb.ends_on
                    and (pb.is_tqc or pb.partner_id = v.partner_id or pb.batch_id = v.id));
  v_new := v.planned_ends_on + v_days;
  if v_new is distinct from v.ends_on then
    update public.batch set ends_on = v_new, updated_at = now() where id = b;
    perform app.notify_batch_students(b, 'batch_dates', 'Your batch now ends on ' || to_char(v_new, 'DD Mon YYYY'),
      'Holidays or exam breaks changed the schedule.', '/student/batch');
  end if;
end $$;

create function app.on_plan_break() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.plan_break; b uuid;
begin
  for r in select * from (select new.* union all select old.*) x where x.id is not null loop
    for b in select id from public.batch
              where not archived and (r.is_tqc or partner_id = r.partner_id or id = r.batch_id) loop
      perform app.recompute_batch_end(b);
    end loop;
  end loop;
  return null;
end $$;
create trigger plan_break_moves_batch after insert or update or delete on public.plan_break
  for each row execute function app.on_plan_break();

revoke all on all functions in schema app from public;
grant execute on function app.tqc_org(), app.is_founder(), app.my_partner_level(), app.batch_partner(uuid),
  app.manages_partner(uuid), app.is_tqc_teacher(uuid), app.teacher_available(uuid, uuid),
  app.can_edit_batch(uuid), app.can_see_profile(uuid), app.can_see_staff_detail(uuid) to authenticated;
revoke all on function app.notify_batch_students(uuid, text, text, text, text), app.audit(text, text, text, jsonb, jsonb),
  app.recompute_batch_end(uuid) from public, authenticated;
grant execute on function app.norm_phone(text) to authenticated;

-- ---------------------------------------------------------------- row-level security

alter table public.partner_contact  enable row level security;
alter table public.staff_detail     enable row level security;
alter table public.partner_teacher  enable row level security;
alter table public.batch_class_slot enable row level security;
alter table public.batch_resource   enable row level security;
alter table public.announcement     enable row level security;

create policy read_contact on public.partner_contact for select to authenticated using (
  app.is_staff() or app.my_role() = 'placement' or (app.my_role() = 'partner' and partner_id = app.my_partner()));
-- Notes are hidden from partner users by reading through staff_details() below; the
-- table itself is readable only by ops and founders.
create policy read_staff_detail on public.staff_detail for select to authenticated using (app.is_staff());
create policy read_partner_teacher on public.partner_teacher for select to authenticated using (
  app.is_staff() or (app.my_role() = 'partner' and partner_id = app.my_partner()) or teacher_id = app.me());
create policy read_slot on public.batch_class_slot for select to authenticated using (app.can_see_batch(batch_id));
create policy read_resource on public.batch_resource for select to authenticated using (app.can_see_batch(batch_id));
create policy read_announcement on public.announcement for select to authenticated using (app.can_see_batch(batch_id));

-- Direct writes: founders only. Everyone else goes through the functions below.
drop policy staff_write_partner_org on public.partner_org;
create policy admin_write_partner_org on public.partner_org for all to authenticated using (app.is_founder()) with check (app.is_founder());
drop policy staff_write_batch on public.batch;
create policy admin_write_batch on public.batch for all to authenticated using (app.is_founder()) with check (app.is_founder());
drop policy staff_write_batch_teacher on public.batch_teacher;
create policy admin_write_batch_teacher on public.batch_teacher for all to authenticated using (app.is_founder()) with check (app.is_founder());

-- Staff details with notes only for ops and founders. One row per visible staff member.
create function public.staff_details(p_ids uuid[])
returns table (profile_id uuid, phone text, qualification text, notes text,
               address_line text, city text, state text, pin text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select d.profile_id, d.phone, d.qualification, case when app.is_staff() then d.notes end,
         d.address_line, d.city, d.state, d.pin, d.updated_at
    from public.staff_detail d
   where d.profile_id = any(p_ids) and app.can_see_staff_detail(d.profile_id)
$$;

-- ---------------------------------------------------------------- partners

create function public.save_partner(p_partner uuid, p_name text, p_kind text,
  p_address_line text, p_city text, p_state text, p_pin text, p_seen_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare old public.partner_org; v_id uuid;
begin
  if p_partner is null then
    if not app.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
    if p_kind not in ('nonprofit','college') then raise exception 'Choose non-profit or college.' using errcode = 'P0001'; end if;
    insert into public.partner_org (name, kind, address_line, city, state, pin)
    values (trim(p_name), p_kind, nullif(trim(p_address_line),''), nullif(trim(p_city),''), nullif(trim(p_state),''), nullif(trim(p_pin),''))
    returning id into v_id;
    perform app.audit('save_partner', 'partner_org', v_id::text, null, jsonb_build_object('name', trim(p_name), 'kind', p_kind));
    return v_id;
  end if;
  select * into old from public.partner_org where id = p_partner for update;
  if not found or not app.manages_partner(p_partner) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_seen_at is not null and old.updated_at > p_seen_at then
    raise exception 'Someone else changed this partner since you opened it. Reload to see their change.' using errcode = 'P0001';
  end if;
  if p_kind is distinct from old.kind and not app.is_staff() then
    raise exception 'Only TQC can change the partner type.' using errcode = 'P0001';
  end if;
  if old.kind = 'tqc' and p_kind <> 'tqc' or old.kind <> 'tqc' and p_kind = 'tqc' then
    raise exception 'The Quest Center''s own record keeps its type.' using errcode = 'P0001';
  end if;
  update public.partner_org set name = trim(p_name), kind = p_kind,
    address_line = nullif(trim(p_address_line),''), city = nullif(trim(p_city),''),
    state = nullif(trim(p_state),''), pin = nullif(trim(p_pin),''), updated_at = now()
   where id = p_partner;
  perform app.audit('save_partner', 'partner_org', p_partner::text,
    jsonb_build_object('name', old.name, 'kind', old.kind, 'city', old.city),
    jsonb_build_object('name', trim(p_name), 'kind', p_kind, 'city', nullif(trim(p_city),'')));
  return p_partner;
end $$;

create function public.set_partner_active(p_partner uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_running int;
begin
  if not app.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_partner = app.tqc_org() then raise exception 'The Quest Center can''t be archived.' using errcode = 'P0001'; end if;
  if not p_active then
    select count(*) into v_running from public.batch
     where partner_id = p_partner and not archived and ends_on >= current_date;
    if v_running > 0 then
      raise exception 'This partner has % running batch(es). End or archive them first.', v_running using errcode = 'P0001';
    end if;
  end if;
  update public.partner_org set active = p_active, updated_at = now() where id = p_partner;
  perform app.audit('set_partner_active', 'partner_org', p_partner::text, null, jsonb_build_object('active', p_active));
end $$;

-- ---------------------------------------------------------------- contacts

create function public.save_partner_contact(p_contact uuid, p_partner uuid, p_name text, p_role_title text,
  p_phone text, p_email text, p_primary boolean, p_notes text,
  p_address_line text, p_city text, p_state text, p_pin text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_contact; v_partner uuid := p_partner; v_first boolean;
begin
  if p_contact is not null then
    select partner_id into v_partner from public.partner_contact where id = p_contact and active;
    if not found then raise exception 'no such contact' using errcode = 'P0002'; end if;
  end if;
  if not app.manages_partner(v_partner) then raise exception 'not allowed' using errcode = '42501'; end if;
  if coalesce(trim(p_phone), '') = '' and coalesce(trim(p_email), '') = '' then
    raise exception 'Give a phone number or an email address for the contact.' using errcode = 'P0001';
  end if;
  v_first := not exists (select 1 from public.partner_contact where partner_id = v_partner and active and id is distinct from p_contact);
  if p_primary or v_first then
    update public.partner_contact set is_primary = false, updated_at = now()
     where partner_id = v_partner and is_primary and id is distinct from p_contact;
  end if;
  if p_contact is null then
    insert into public.partner_contact (partner_id, name, role_title, phone, email, is_primary, notes, address_line, city, state, pin)
    values (v_partner, trim(p_name), nullif(trim(p_role_title),''), app.norm_phone(p_phone), nullif(lower(trim(p_email)),''),
            p_primary or v_first, nullif(trim(p_notes),''), nullif(trim(p_address_line),''), nullif(trim(p_city),''),
            nullif(trim(p_state),''), nullif(trim(p_pin),''))
    returning id into v_id;
  else
    update public.partner_contact set name = trim(p_name), role_title = nullif(trim(p_role_title),''),
      phone = app.norm_phone(p_phone), email = nullif(lower(trim(p_email)),''),
      is_primary = (p_primary or v_first or is_primary and not exists (
        select 1 from public.partner_contact c2 where c2.partner_id = v_partner and c2.active and c2.is_primary and c2.id <> p_contact)),
      notes = nullif(trim(p_notes),''), address_line = nullif(trim(p_address_line),''), city = nullif(trim(p_city),''),
      state = nullif(trim(p_state),''), pin = nullif(trim(p_pin),''), updated_at = now()
     where id = p_contact;
  end if;
  perform app.audit('save_partner_contact', 'partner_contact', v_id::text, null,
    jsonb_build_object('partner', v_partner, 'name', trim(p_name), 'primary', p_primary or v_first));
  return v_id;
end $$;

create function public.remove_partner_contact(p_contact uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.partner_contact; v_next uuid;
begin
  select * into c from public.partner_contact where id = p_contact and active for update;
  if not found or not app.manages_partner(c.partner_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.partner_contact set active = false, is_primary = false, updated_at = now() where id = p_contact;
  if c.is_primary then
    select id into v_next from public.partner_contact where partner_id = c.partner_id and active order by created_at limit 1;
    if v_next is not null then update public.partner_contact set is_primary = true where id = v_next; end if;
  end if;
  perform app.audit('remove_partner_contact', 'partner_contact', p_contact::text, jsonb_build_object('name', c.name), null);
end $$;

-- ---------------------------------------------------------------- people: teachers and partner users

-- Creates or edits a teacher or partner user. p_home is the home organisation:
-- TQC (or null) for a TQC teacher, the partner for a partner teacher or partner user.
create function public.save_staff(p_profile uuid, p_role public.app_role, p_email text, p_name text, p_home uuid,
  p_level text, p_active boolean, p_phone text, p_qualification text, p_notes text,
  p_address_line text, p_city text, p_state text, p_pin text, p_seen_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare old public.profile; v_id uuid := p_profile; v_email text := lower(trim(p_email)); v_lead text;
begin
  if p_role not in ('teacher','partner','placement','ops','super_admin') then
    raise exception 'Use the batch page to add students.' using errcode = 'P0001';
  end if;
  if p_role = 'partner' and p_home is null then raise exception 'Choose the partner organisation.' using errcode = 'P0001'; end if;
  if p_role = 'partner' and coalesce(p_level, '') not in ('admin','viewer') then
    raise exception 'Choose admin or viewer.' using errcode = 'P0001';
  end if;
  -- Who may: ops/founders by role rules; a partner admin only teachers and users of their own organisation.
  if app.is_staff() then
    if not app.may_assign_role(p_role) then raise exception 'not allowed' using errcode = '42501'; end if;
  elsif not (p_role in ('teacher','partner') and p_home is not null and p_home <> app.tqc_org() and app.manages_partner(p_home)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if p_profile is null then
    if exists (select 1 from public.profile where lower(email) = v_email) then
      raise exception 'Someone with this email is already in Mera Safar.' using errcode = 'P0001';
    end if;
    insert into public.profile (email, full_name, role, partner_id, partner_level, active)
    values (v_email, trim(p_name), p_role, case when p_role in ('ops','super_admin','placement') then null else p_home end,
            case when p_role = 'partner' then p_level end, true)
    returning id into v_id;
  else
    select * into old from public.profile where id = p_profile for update;
    if not found then raise exception 'no such person' using errcode = 'P0002'; end if;
    if not app.is_staff() and not (old.role in ('teacher','partner') and old.partner_id = p_home and old.partner_id = app.my_partner()) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    if app.my_role() = 'ops' and old.role in ('ops','super_admin') then raise exception 'not allowed' using errcode = '42501'; end if;
    if p_role <> old.role and not app.is_founder() then raise exception 'Only a founder can change someone''s role.' using errcode = 'P0001'; end if;
    if p_seen_at is not null and old.updated_at > p_seen_at then
      raise exception 'Someone else changed this person since you opened it. Reload to see their change.' using errcode = 'P0001';
    end if;
    if p_profile = app.me() and (not p_active or p_role <> old.role) then
      raise exception 'You cannot change your own role or switch yourself off.' using errcode = 'P0001';
    end if;
    if v_email <> lower(old.email) then
      if old.auth_user_id is not null and not app.is_staff() then
        raise exception 'This person has already signed in, so only TQC can change their email.' using errcode = 'P0001';
      end if;
      if exists (select 1 from public.profile where lower(email) = v_email and id <> p_profile) then
        raise exception 'That email is already used by someone else in Mera Safar.' using errcode = 'P0001';
      end if;
    end if;
    -- Keep the app usable: a founder, and a partner admin per partner, always remain.
    if old.role = 'super_admin' and (p_role <> 'super_admin' or not p_active)
       and not exists (select 1 from public.profile where role = 'super_admin' and active and id <> p_profile) then
      raise exception 'Mera Safar needs at least one founder.' using errcode = 'P0001';
    end if;
    if old.role = 'partner' and old.partner_level = 'admin' and (p_level <> 'admin' or not p_active or p_role <> 'partner')
       and not exists (select 1 from public.profile where role = 'partner' and partner_level = 'admin' and active
                        and partner_id = old.partner_id and id <> p_profile) then
      raise exception 'Every partner needs at least one admin. Add another admin first.' using errcode = 'P0001';
    end if;
    if old.role = 'teacher' and not p_active then
      select string_agg(b.name, ', ') into v_lead from public.batch_teacher bt join public.batch b on b.id = bt.batch_id
       where bt.teacher_id = p_profile and bt.is_lead and not b.archived and b.ends_on >= current_date;
      if v_lead is not null then
        raise exception 'Make someone else lead teacher of % first.', v_lead using errcode = 'P0001';
      end if;
    end if;
    update public.profile set email = v_email, full_name = trim(p_name), role = p_role,
      partner_id = case when p_role in ('ops','super_admin','placement') then null else p_home end,
      partner_level = case when p_role = 'partner' then p_level end, active = p_active, updated_at = now()
     where id = p_profile;
    if not p_active then delete from public.batch_teacher where teacher_id = p_profile and not is_lead; end if;
  end if;

  insert into public.staff_detail (profile_id, phone, qualification, notes, address_line, city, state, pin, updated_by)
  values (v_id, app.norm_phone(p_phone), nullif(trim(p_qualification),''),
          case when app.is_staff() then nullif(trim(p_notes),'') end,
          nullif(trim(p_address_line),''), nullif(trim(p_city),''), nullif(trim(p_state),''), nullif(trim(p_pin),''), app.me())
  on conflict (profile_id) do update set phone = excluded.phone, qualification = excluded.qualification,
    notes = case when app.is_staff() then excluded.notes else public.staff_detail.notes end,
    address_line = excluded.address_line, city = excluded.city, state = excluded.state, pin = excluded.pin,
    updated_at = now(), updated_by = app.me();

  perform app.audit('save_staff', 'profile', v_id::text,
    case when old.id is null then null else jsonb_build_object('name', old.full_name, 'role', old.role, 'home', old.partner_id, 'active', old.active, 'email', old.email) end,
    jsonb_build_object('name', trim(p_name), 'role', p_role, 'home', p_home, 'level', p_level, 'active', p_active, 'email', v_email));
  return v_id;
end $$;

create function public.set_partner_teacher(p_partner uuid, p_teacher uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not app.is_tqc_teacher(p_teacher) then raise exception 'Only TQC teachers are linked to partners.' using errcode = 'P0001'; end if;
  if p_on then
    insert into public.partner_teacher (partner_id, teacher_id) values (p_partner, p_teacher) on conflict do nothing;
  else
    delete from public.partner_teacher where partner_id = p_partner and teacher_id = p_teacher;
  end if;
  perform app.audit('set_partner_teacher', 'partner_org', p_partner::text, null, jsonb_build_object('teacher', p_teacher, 'on', p_on));
end $$;

-- ---------------------------------------------------------------- batches

-- p_slots: [{"weekday":1,"start":"10:00","end":"12:00"}, ...]
create function public.save_batch(p_batch uuid, p_partner uuid, p_programme uuid, p_name text,
  p_starts date, p_ends date, p_cadence text, p_classroom_url text, p_slots jsonb, p_seen_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare old public.batch; v_id uuid := p_batch; v_course text; v_code text; s jsonb; v_old_class text;
begin
  if not app.manages_partner(p_partner) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_ends <= p_starts then raise exception 'The end date must be after the start date.' using errcode = 'P0001'; end if;
  if coalesce(trim(p_classroom_url), '') <> '' and (trim(p_classroom_url) !~ '^https://classroom\.google\.com/[^\s]+$' or length(trim(p_classroom_url)) > 300) then
    raise exception 'Paste the class link from Google Classroom (it starts https://classroom.google.com/).' using errcode = 'P0001';
  end if;
  -- The /c/<code> part of a class link is the course id in base64.
  v_code := substring(trim(p_classroom_url) from '/c/([A-Za-z0-9_-]+)');
  if v_code is not null then
    begin
      v_course := convert_from(decode(rpad(translate(v_code, '-_', '+/'), ((length(v_code) + 3) / 4) * 4, '='), 'base64'), 'UTF8');
      if v_course !~ '^[0-9]{6,20}$' then v_course := null; end if;
    exception when others then v_course := null;
    end;
  end if;

  if p_batch is null then
    insert into public.batch (partner_id, programme_id, name, starts_on, ends_on, planned_ends_on, plan_cadence, classroom_course_id)
    values (p_partner, p_programme, trim(p_name), p_starts, p_ends, p_ends, p_cadence, v_course)
    returning id into v_id;
  else
    select * into old from public.batch where id = p_batch for update;
    if not found or not app.manages_partner(old.partner_id) then raise exception 'not allowed' using errcode = '42501'; end if;
    if p_partner <> old.partner_id and not app.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
    if p_seen_at is not null and old.updated_at > p_seen_at then
      raise exception 'Someone else changed this batch since you opened it. Reload to see their change.' using errcode = 'P0001';
    end if;
    update public.batch set partner_id = p_partner, programme_id = p_programme, name = trim(p_name),
      starts_on = p_starts, planned_ends_on = p_ends, ends_on = p_ends, plan_cadence = p_cadence,
      classroom_course_id = coalesce(v_course, case when coalesce(trim(p_classroom_url),'') = '' then null else classroom_course_id end),
      updated_at = now()
     where id = p_batch;
  end if;

  -- Classroom link lives with the batch's content links.
  select url into v_old_class from public.batch_resource where batch_id = v_id and kind = 'classroom' and active;
  if coalesce(trim(p_classroom_url), '') is distinct from coalesce(v_old_class, '') then
    update public.batch_resource set active = false where batch_id = v_id and kind = 'classroom' and active;
    if coalesce(trim(p_classroom_url), '') <> '' then
      insert into public.batch_resource (batch_id, kind, title, url, sort, created_by)
      values (v_id, 'classroom', 'Google Classroom', trim(p_classroom_url), -1, app.me());
    end if;
    if p_batch is not null then
      perform app.notify_batch_students(v_id, 'batch_classroom', 'Your Google Classroom link changed', null, '/student/batch');
    end if;
  end if;

  if p_slots is not null then
    if jsonb_typeof(p_slots) <> 'array' or jsonb_array_length(p_slots) > 14 then
      raise exception 'bad timetable' using errcode = '22023';
    end if;
    delete from public.batch_class_slot where batch_id = v_id;
    for s in select * from jsonb_array_elements(p_slots) loop
      if (s->>'end')::time <= (s->>'start')::time then
        raise exception 'Each class must end after it starts.' using errcode = 'P0001';
      end if;
      insert into public.batch_class_slot (batch_id, weekday, start_time, end_time)
      values (v_id, (s->>'weekday')::int, (s->>'start')::time, (s->>'end')::time);
    end loop;
  end if;

  perform app.recompute_batch_end(v_id);
  if p_batch is not null and (old.starts_on <> p_starts or old.planned_ends_on <> p_ends) then
    perform app.notify_batch_students(v_id, 'batch_dates', 'Your batch dates changed',
      'Now ' || to_char(p_starts, 'DD Mon YYYY') || ' to ' || to_char((select ends_on from public.batch where id = v_id), 'DD Mon YYYY') || '.', '/student/batch');
  end if;
  perform app.audit('save_batch', 'batch', v_id::text,
    case when p_batch is null then null else jsonb_build_object('name', old.name, 'starts', old.starts_on, 'ends', old.planned_ends_on, 'partner', old.partner_id) end,
    jsonb_build_object('name', trim(p_name), 'starts', p_starts, 'ends', p_ends, 'partner', p_partner, 'classroom', nullif(trim(p_classroom_url),'')));
  return v_id;
end $$;

create function public.set_batch_archived(p_batch uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_active int;
begin
  if not app.manages_partner(app.batch_partner(p_batch)) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_archived then
    select count(*) into v_active from public.enrolment where batch_id = p_batch and status = 'active';
    if v_active > 0 then
      raise exception 'This batch still has % active student(s). Mark them completed, dropped or transferred first.', v_active using errcode = 'P0001';
    end if;
  end if;
  update public.batch set archived = p_archived, updated_at = now() where id = p_batch;
  perform app.audit('set_batch_archived', 'batch', p_batch::text, null, jsonb_build_object('archived', p_archived));
end $$;

drop function public.set_batch_teacher(uuid, uuid, boolean);
create function public.set_batch_teacher(p_batch uuid, p_teacher uuid, p_on boolean, p_lead boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if not app.manages_partner(app.batch_partner(p_batch)) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_on then
    if not app.teacher_available(p_batch, p_teacher) then
      raise exception 'This teacher isn''t available to this partner. Use one of the partner''s teachers or a TQC teacher linked to it.' using errcode = 'P0001';
    end if;
    if p_lead then update public.batch_teacher set is_lead = false where batch_id = p_batch and is_lead; end if;
    insert into public.batch_teacher (batch_id, teacher_id, is_lead)
    values (p_batch, p_teacher, p_lead or not exists (select 1 from public.batch_teacher where batch_id = p_batch))
    on conflict (batch_id, teacher_id) do update set is_lead = excluded.is_lead or public.batch_teacher.is_lead;
    select full_name into v_name from public.profile where id = p_teacher;
    perform app.notify_batch_students(p_batch, 'batch_teacher', v_name || ' is now teaching your batch', null, '/student/batch');
  else
    if exists (select 1 from public.batch_teacher where batch_id = p_batch and teacher_id = p_teacher and is_lead)
       and exists (select 1 from public.batch_teacher where batch_id = p_batch and teacher_id <> p_teacher) then
      raise exception 'Make another teacher lead before removing the lead teacher.' using errcode = 'P0001';
    end if;
    delete from public.batch_teacher where batch_id = p_batch and teacher_id = p_teacher;
  end if;
  perform app.audit('set_batch_teacher', 'batch', p_batch::text, null, jsonb_build_object('teacher', p_teacher, 'on', p_on, 'lead', p_lead));
end $$;

-- ---------------------------------------------------------------- content links and announcements

create function public.save_batch_resource(p_resource uuid, p_batch uuid, p_kind text, p_title text, p_url text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_resource; v_batch uuid := p_batch;
begin
  if p_resource is not null then
    select batch_id into v_batch from public.batch_resource where id = p_resource and active;
    if not found then raise exception 'no such link' using errcode = 'P0002'; end if;
  end if;
  if not app.can_edit_batch(v_batch) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_kind = 'classroom' then raise exception 'Set the Google Classroom link on the batch itself.' using errcode = 'P0001'; end if;
  if trim(p_url) !~ '^https://[^\s]+$' or length(trim(p_url)) not between 12 and 500 then raise exception 'Links must start with https://' using errcode = 'P0001'; end if;
  if p_resource is null then
    insert into public.batch_resource (batch_id, kind, title, url, sort, created_by)
    values (v_batch, p_kind, trim(p_title), trim(p_url),
            coalesce((select max(sort) + 1 from public.batch_resource where batch_id = v_batch), 0), app.me())
    returning id into v_id;
  else
    update public.batch_resource set kind = p_kind, title = trim(p_title), url = trim(p_url) where id = p_resource;
  end if;
  perform app.audit('save_batch_resource', 'batch', v_batch::text, null, jsonb_build_object('resource', v_id, 'title', trim(p_title)));
  return v_id;
end $$;

create function public.remove_batch_resource(p_resource uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_batch uuid;
begin
  select batch_id into v_batch from public.batch_resource where id = p_resource and active;
  if not found or not app.can_edit_batch(v_batch) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.batch_resource set active = false where id = p_resource;
  perform app.audit('remove_batch_resource', 'batch', v_batch::text, null, jsonb_build_object('resource', p_resource));
end $$;

create function public.post_announcement(p_batch uuid, p_title text, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not app.can_edit_batch(p_batch) then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.announcement (batch_id, title, body, posted_by)
  values (p_batch, trim(p_title), nullif(trim(p_body), ''), app.me()) returning id into v_id;
  perform app.notify_batch_students(p_batch, 'announcement', trim(p_title), left(nullif(trim(p_body), ''), 200), '/student/batch');
  perform app.audit('post_announcement', 'batch', p_batch::text, null, jsonb_build_object('announcement', v_id));
  return v_id;
end $$;

-- ---------------------------------------------------------------- grants

revoke all on function public.staff_details(uuid[]),
  public.save_partner(uuid, text, text, text, text, text, text, timestamptz),
  public.set_partner_active(uuid, boolean),
  public.save_partner_contact(uuid, uuid, text, text, text, text, boolean, text, text, text, text, text),
  public.remove_partner_contact(uuid),
  public.save_staff(uuid, public.app_role, text, text, uuid, text, boolean, text, text, text, text, text, text, text, timestamptz),
  public.set_partner_teacher(uuid, uuid, boolean),
  public.save_batch(uuid, uuid, uuid, text, date, date, text, text, jsonb, timestamptz),
  public.set_batch_archived(uuid, boolean),
  public.set_batch_teacher(uuid, uuid, boolean, boolean),
  public.save_batch_resource(uuid, uuid, text, text, text),
  public.remove_batch_resource(uuid),
  public.post_announcement(uuid, text, text) from public, anon;
grant execute on function public.staff_details(uuid[]),
  public.save_partner(uuid, text, text, text, text, text, text, timestamptz),
  public.set_partner_active(uuid, boolean),
  public.save_partner_contact(uuid, uuid, text, text, text, text, boolean, text, text, text, text, text),
  public.remove_partner_contact(uuid),
  public.save_staff(uuid, public.app_role, text, text, uuid, text, boolean, text, text, text, text, text, text, text, timestamptz),
  public.set_partner_teacher(uuid, uuid, boolean),
  public.save_batch(uuid, uuid, uuid, text, date, date, text, text, jsonb, timestamptz),
  public.set_batch_archived(uuid, boolean),
  public.set_batch_teacher(uuid, uuid, boolean, boolean),
  public.save_batch_resource(uuid, uuid, text, text, text),
  public.remove_batch_resource(uuid),
  public.post_announcement(uuid, text, text) to authenticated;

-- Existing TQC teachers already teaching a partner's batch are linked to that partner.
insert into public.partner_teacher (partner_id, teacher_id)
select distinct b.partner_id, bt.teacher_id from public.batch_teacher bt join public.batch b on b.id = bt.batch_id
 where app.is_tqc_teacher(bt.teacher_id) and b.partner_id <> app.tqc_org()
on conflict do nothing;
