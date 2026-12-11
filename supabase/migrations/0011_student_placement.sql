-- 0011_student_placement: the student life cycle (completed, dropped,
-- transferred, pending join requests), student details, placement-ready
-- marking by teachers and founders, job offers with salary, teacher feedback
-- that goes only to founders, certificates with a public check page, second
-- sign-in emails and access requests, attendance edit window, programmes,
-- TQC-wide holidays, and the dropped-interview rule (journey plan, 11 Dec 2026).

-- ---------------------------------------------------------------- student life cycle

alter table public.enrolment drop constraint if exists enrolment_status_check;
alter table public.enrolment add constraint enrolment_status_check
  check (status in ('pending','active','completed','dropped','transferred'));
alter table public.enrolment
  add column ended_on      date,
  add column ended_reason  text check (length(ended_reason) <= 300),
  add column ready_by      uuid references public.profile(id),
  add column ready_at      timestamptz,
  add column ready_reason  text check (length(ready_reason) <= 300);
-- One place at a time: a pending request counts too.
drop index if exists public.enrolment_one_active;
create unique index enrolment_one_active on public.enrolment(student_id) where status in ('active','pending');

create table public.student_detail (
  profile_id       uuid primary key references public.profile(id) on delete cascade,
  phone            text check (phone ~ '^\+91[6-9][0-9]{9}$'),
  date_of_birth    date check (date_of_birth between date '1950-01-01' and current_date),
  guardian_name    text check (length(guardian_name) <= 120),
  guardian_phone   text check (guardian_phone ~ '^\+91[6-9][0-9]{9}$'),
  address_line     text check (length(address_line) <= 200),
  city             text check (length(city) <= 80),
  state            text check (length(state) <= 80),
  pin              text check (pin ~ '^[1-9][0-9]{5}$'),
  parent_consent_on date,
  updated_at       timestamptz not null default now(),
  updated_by       uuid references public.profile(id)
);
alter table public.student_detail enable row level security;
-- The student, staff, the student's teachers and partner. Placement reads the phone through student_contact().
create policy read_student_detail on public.student_detail for select to authenticated using (
  profile_id = app.me() or (app.my_role() in ('ops','super_admin','teacher','partner') and app.can_see_profile(profile_id)));

create function public.student_contact(p_student uuid) returns text
language sql stable security definer set search_path = '' as $$
  select phone from public.student_detail where profile_id = p_student and app.can_see_profile(p_student)
$$;

create function app.can_edit_student(s uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_staff() or exists (
    select 1 from public.enrolment e where e.student_id = s and e.status in ('active','pending','completed')
       and app.can_edit_batch(e.batch_id))
$$;

-- Name, email (until first sign-in, unless TQC) and the optional details.
create function public.save_student(p_student uuid, p_name text, p_email text, p_phone text, p_dob date,
  p_guardian_name text, p_guardian_phone text, p_address_line text, p_city text, p_state text, p_pin text,
  p_consent boolean default null)
returns void language plpgsql security definer set search_path = '' as $$
declare old public.profile; v_email text := lower(trim(p_email));
begin
  select * into old from public.profile where id = p_student and role = 'student' for update;
  if not found or not app.can_edit_student(p_student) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_email <> lower(old.email) then
    if old.auth_user_id is not null and not app.is_staff() then
      raise exception 'This student has already signed in, so only TQC can change their email.' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.profile where lower(email) = v_email and id <> p_student) then
      raise exception 'That email is already used by someone else in Mera Safar.' using errcode = 'P0001';
    end if;
  end if;
  update public.profile set full_name = trim(p_name), email = v_email, updated_at = now() where id = p_student;
  insert into public.student_detail (profile_id, phone, date_of_birth, guardian_name, guardian_phone,
    address_line, city, state, pin, parent_consent_on, updated_by)
  values (p_student, app.norm_phone(p_phone), p_dob, nullif(trim(p_guardian_name),''), app.norm_phone(p_guardian_phone),
    nullif(trim(p_address_line),''), nullif(trim(p_city),''), nullif(trim(p_state),''), nullif(trim(p_pin),''),
    case when p_consent then current_date end, app.me())
  on conflict (profile_id) do update set phone = excluded.phone, date_of_birth = excluded.date_of_birth,
    guardian_name = excluded.guardian_name, guardian_phone = excluded.guardian_phone,
    address_line = excluded.address_line, city = excluded.city, state = excluded.state, pin = excluded.pin,
    parent_consent_on = case when p_consent is null then public.student_detail.parent_consent_on
                             when p_consent then coalesce(public.student_detail.parent_consent_on, current_date) end,
    updated_at = now(), updated_by = app.me();
  perform app.audit('save_student', 'profile', p_student::text,
    jsonb_build_object('name', old.full_name, 'email', old.email), jsonb_build_object('name', trim(p_name), 'email', v_email));
end $$;

-- Exit feedback form for a batch, created once, when the first student completes.
create function app.exit_form(b uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select id into v from public.feedback_form where batch_id = b and title = 'End of course feedback';
  if v is null then
    insert into public.feedback_form (batch_id, title, questions, created_by)
    values (b, 'End of course feedback', '[
      {"id":"q1","kind":"rating","label":"How useful was this course for your career?"},
      {"id":"q2","kind":"rating","label":"How clear were the classes?"},
      {"id":"q3","kind":"rating","label":"How helpful were your teachers?"},
      {"id":"q4","kind":"rating","label":"How likely are you to recommend TQC to a friend?"},
      {"id":"q5","kind":"text","label":"What should we change or keep doing?"}]'::jsonb, app.me())
    returning id into v;
  end if;
  return v;
end $$;

drop function public.end_enrolment(uuid, text);
create function public.end_enrolment(p_enrolment uuid, p_status text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.enrolment; v_form uuid;
begin
  if p_status not in ('completed','dropped') then raise exception 'bad status' using errcode = '22023'; end if;
  if length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Give a short reason.' using errcode = 'P0001'; end if;
  select * into e from public.enrolment where id = p_enrolment for update;
  if not found or not app.can_edit_batch(e.batch_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if e.status not in ('active','pending') then raise exception 'This place has already ended.' using errcode = 'P0001'; end if;
  update public.enrolment set status = p_status, ended_on = current_date, ended_reason = trim(p_reason) where id = p_enrolment;
  if p_status = 'completed' then
    v_form := app.exit_form(e.batch_id);
    insert into public.notification (profile_id, kind, title, body, link)
    values (e.student_id, 'completed', 'Congratulations on completing your course!',
            'Your certificate is ready on My journey. Please tell us how the course went.', '/student');
  end if;
  if app.my_role() = 'partner' then
    perform app.notify_role(array['super_admin']::public.app_role[], 'partner_change',
      'A partner marked a student ' || p_status, trim(p_reason), '/batch/' || e.batch_id || '/people');
  end if;
  perform app.audit('end_enrolment', 'enrolment', p_enrolment::text,
    jsonb_build_object('status', e.status), jsonb_build_object('status', p_status, 'reason', trim(p_reason)));
end $$;

-- Ends the current place as transferred and opens one in the new batch (staff only:
-- the new batch may belong to another partner).
create function public.transfer_student(p_enrolment uuid, p_to_batch uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare e public.enrolment; v_new uuid;
begin
  if not app.is_staff() then raise exception 'Only TQC can move a student between batches.' using errcode = 'P0001'; end if;
  if length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Give a short reason.' using errcode = 'P0001'; end if;
  select * into e from public.enrolment where id = p_enrolment and status = 'active' for update;
  if not found then raise exception 'That student has no current place.' using errcode = 'P0001'; end if;
  if e.batch_id = p_to_batch then raise exception 'The student is already in that batch.' using errcode = 'P0001'; end if;
  update public.enrolment set status = 'transferred', ended_on = current_date, ended_reason = trim(p_reason) where id = p_enrolment;
  insert into public.enrolment (student_id, batch_id, background) values (e.student_id, p_to_batch, e.background) returning id into v_new;
  insert into public.notification (profile_id, kind, title, link)
  values (e.student_id, 'transferred', 'You have moved to a new batch', '/student/batch');
  perform app.audit('transfer_student', 'enrolment', p_enrolment::text,
    jsonb_build_object('batch', e.batch_id), jsonb_build_object('batch', p_to_batch, 'new', v_new, 'reason', trim(p_reason)));
  return v_new;
end $$;

-- The student's current or most recent place; completed students keep read access.
create or replace function app.my_batch() returns uuid
language sql stable security definer set search_path = '' as $$
  select batch_id from public.enrolment where student_id = app.me()
   order by (status = 'active') desc, created_at desc limit 1
$$;

-- Teachers keep seeing students who completed their batch (alumni follow-up, certificates).
create or replace function app.can_see_profile(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p = app.me() or case app.my_role()
    when 'ops' then true
    when 'super_admin' then true
    when 'placement' then exists (select 1 from public.profile where id = p and role = 'student')
    when 'teacher' then exists (
      select 1 from public.enrolment e
      join public.batch_teacher bt on bt.batch_id = e.batch_id
      where e.student_id = p and e.status in ('active','pending','completed') and bt.teacher_id = app.me())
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

-- ---------------------------------------------------------------- placement-ready

drop function public.set_placement_ready(uuid, boolean);
create function public.set_placement_ready(p_enrolment uuid, p_ready boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.enrolment; v_name text;
begin
  select * into e from public.enrolment where id = p_enrolment for update;
  if not found then raise exception 'no such enrolment' using errcode = 'P0002'; end if;
  -- Teachers of the student's batch and founders decide. Placement and ops only read.
  if not (app.is_founder() or (app.my_role() = 'teacher' and app.teaches(e.batch_id))) then
    raise exception 'Only the student''s teacher or a founder can mark placement readiness.' using errcode = 'P0001';
  end if;
  if not p_ready and e.placement_ready and length(coalesce(trim(p_reason), '')) < 3 then
    raise exception 'Give a short reason for taking the mark off.' using errcode = 'P0001';
  end if;
  update public.enrolment set placement_ready = p_ready, ready_by = app.me(), ready_at = now(),
    ready_reason = nullif(trim(p_reason), '') where id = p_enrolment;
  select full_name into v_name from public.profile where id = e.student_id;
  if p_ready and not e.placement_ready then
    insert into public.notification (profile_id, kind, title, body, link)
    values (e.student_id, 'placement_ready', 'You are marked ready for placement',
            'Keep practising interviews, and log every job interview you attend so the placement team can help.', '/student/interview');
    perform app.notify_role(array['placement']::public.app_role[], 'placement_ready', v_name || ' is ready for placement', null, '/placement');
  elsif not p_ready and e.placement_ready then
    perform app.notify_role(array['placement']::public.app_role[], 'placement_unready',
      v_name || ' is no longer marked ready', trim(p_reason), '/placement');
  end if;
  perform app.audit('set_placement_ready', 'enrolment', p_enrolment::text,
    jsonb_build_object('placement_ready', e.placement_ready), jsonb_build_object('placement_ready', p_ready, 'reason', p_reason));
end $$;

-- ---------------------------------------------------------------- job offers and outcomes

alter table public.placement_interview drop constraint if exists placement_interview_stage_check;
alter table public.placement_interview add constraint placement_interview_stage_check check (stage in
  ('applied','interviewed','next_round','offer','joined','placed','declined','not_selected','offer_withdrawn','left_job'));
alter table public.placement_interview
  add column monthly_salary_inr int check (monthly_salary_inr between 3000 and 500000),
  add column joining_on   date,
  add column ended_on     date,
  add column confirmed_by uuid references public.profile(id),
  add column confirmed_at timestamptz;
update public.placement_interview set stage = 'placed' where stage = 'joined';

-- A student's own entry stays unconfirmed until placement, ops or a founder confirms it.
create function public.confirm_placement(p_id uuid, p_confirmed boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(app.my_role() not in ('placement','ops','super_admin'), true) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.placement_interview set confirmed_by = case when p_confirmed then app.me() end,
    confirmed_at = case when p_confirmed then now() end, updated_at = now() where id = p_id;
  if not found then raise exception 'no such entry' using errcode = 'P0002'; end if;
  perform app.audit('confirm_placement', 'placement_interview', p_id::text, null, jsonb_build_object('confirmed', p_confirmed));
end $$;
-- Any edit by the student clears the confirmation.
create function app.on_placement_edit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if app.my_role() = 'student' then new.confirmed_by := null; new.confirmed_at := null; end if;
  return new;
end $$;
create trigger placement_interview_unconfirm before update on public.placement_interview
  for each row execute function app.on_placement_edit();

-- Funder numbers: trained, completed, ready, placed (latest stage), salaries. Staff only.
create function public.impact_numbers(p_partner uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with e as (
    select en.* from public.enrolment en join public.batch b on b.id = en.batch_id
     where en.status <> 'pending' and (p_partner is null or b.partner_id = p_partner)
  ), latest as (
    select distinct on (pi.student_id) pi.student_id, pi.stage, pi.monthly_salary_inr, pi.confirmed_at
      from public.placement_interview pi where pi.student_id in (select student_id from e)
     order by pi.student_id, pi.held_on desc, pi.updated_at desc
  ), placed as (
    select * from latest where stage = 'placed' and confirmed_at is not null
  ), english as (
    select s.student_id, min(s.percent) filter (where s.attempt_no = (select min(attempt_no) from public.interview_session x
              where x.student_id = s.student_id and x.kind = 'english' and x.state = 'scored')) as first_pct,
           max(s.percent) as best_pct
      from public.interview_session s where s.kind = 'english' and s.state = 'scored'
       and s.student_id in (select student_id from e) group by s.student_id
  )
  select case when app.is_staff() then jsonb_build_object(
    'enrolled', (select count(distinct student_id) from e),
    'completed', (select count(*) from e where status = 'completed'),
    'dropped', (select count(*) from e where status = 'dropped'),
    'active', (select count(*) from e where status = 'active'),
    'ready', (select count(*) from e where placement_ready),
    'placed', (select count(*) from placed),
    'salary_avg', (select round(avg(monthly_salary_inr)) from placed where monthly_salary_inr is not null),
    'salary_median', (select percentile_cont(0.5) within group (order by monthly_salary_inr) from placed where monthly_salary_inr is not null),
    'english_students', (select count(*) from english where best_pct is not null),
    'english_gain_avg', (select round(avg(best_pct - first_pct)) from english where first_pct is not null)
  ) end
$$;

-- ---------------------------------------------------------------- Talk to Us: teacher feedback goes to founders

alter table public.support_request drop constraint if exists support_request_topic_check;
alter table public.support_request add constraint support_request_topic_check
  check (topic in ('course','placement','other','concern','teacher_feedback'));
alter table public.support_request add column founder_only boolean not null default false;

create function app.on_support_request_before() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.founder_only := new.topic in ('teacher_feedback','concern');
  return new;
end $$;
create trigger support_request_before before insert on public.support_request
  for each row execute function app.on_support_request_before();

-- Founder-only requests: the student, founders, and whoever a founder hands it to (never the teacher named).
create or replace function app.can_handle_request(r uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.support_request s
    where s.id = r and s.about_teacher_id is distinct from app.me() and (
      app.my_role() = 'super_admin'
      or (app.my_role() = 'ops' and not s.founder_only)
      or s.assigned_to = app.me()
    ))
$$;

create or replace function app.on_support_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify_role(
    case when new.founder_only then array['super_admin']::public.app_role[] else array['ops','super_admin']::public.app_role[] end,
    case when new.flagged then 'support_urgent' else 'support_new' end,
    case when new.flagged then 'Urgent: a student may need help now'
         when new.founder_only then 'New feedback for founders' else 'New Talk to Us request' end,
    'Topic: ' || new.topic || case when new.mode = 'call' then ' · asks for a call' else '' end,
    '/talk/' || new.id);
  return new;
end $$;

create or replace function public.support_update(p_request uuid, p_status text, p_assign uuid default null, p_unassign boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.support_request; v_assigner boolean;
begin
  select * into s from public.support_request where id = p_request for update;
  if not found or not app.can_handle_request(p_request) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_status is not null and p_status not in ('seen','replied','closed','sent') then
    raise exception 'bad status' using errcode = '22023';
  end if;
  v_assigner := app.my_role() = 'super_admin' or (app.my_role() = 'ops' and not s.founder_only);
  if (p_assign is not null or p_unassign) and not v_assigner then
    raise exception 'only ops or a founder can assign' using errcode = '42501';
  end if;
  if p_assign is not null and (p_assign = s.about_teacher_id or not exists (
       select 1 from public.profile where id = p_assign and active and role in ('teacher','placement','ops','super_admin'))) then
    raise exception 'cannot assign to this person' using errcode = '22023';
  end if;
  update public.support_request set
    status = coalesce(p_status, status),
    assigned_to = case when p_unassign then null else coalesce(p_assign, assigned_to) end,
    updated_at = now()
  where id = p_request;
  perform app.audit('support_update', 'support_request', p_request::text, null,
    jsonb_build_object('status', p_status, 'assigned_to', p_assign, 'unassign', p_unassign));
  if p_assign is not null then
    insert into public.notification (profile_id, kind, title, link)
    values (p_assign, 'support_assigned', 'Assigned to you: ' || s.subject, '/talk/' || s.id);
  end if;
end $$;

-- Ops dashboards still count founder-only requests, without text.
-- Daily reminder to founders for unanswered teacher feedback past the response target.
create function app.remind_founders() returns void
language plpgsql security definer set search_path = '' as $$
declare v_days int := coalesce((select (value #>> '{}')::int from public.app_setting where key = 'support.response_days'), 2);
  v_n int;
begin
  select count(*) into v_n from public.support_request
   where founder_only and status in ('sent','seen') and created_at < now() - make_interval(days => v_days);
  if v_n > 0 then
    perform app.notify_role(array['super_admin']::public.app_role[], 'founder_reminder',
      v_n || ' feedback request(s) waiting for a founder''s reply', null, '/talk');
  end if;
end $$;

-- ---------------------------------------------------------------- certificates

create table public.certificate (
  id            uuid primary key default gen_random_uuid(),
  enrolment_id  uuid not null references public.enrolment(id) on delete cascade,
  code          text not null unique check (code ~ '^[A-Z0-9]{10}$'),
  issued_by     uuid references public.profile(id),
  issued_at     timestamptz not null default now(),
  revoked_at    timestamptz
);
create unique index certificate_one_live on public.certificate(enrolment_id) where revoked_at is null;
alter table public.certificate enable row level security;
create policy read_certificate on public.certificate for select to authenticated using (
  exists (select 1 from public.enrolment e where e.id = enrolment_id and app.can_see_profile(e.student_id)));

-- Issues (or re-issues, revoking the old code) a certificate for a completed place.
create function public.issue_certificate(p_enrolment uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare e public.enrolment; v_code text;
begin
  select * into e from public.enrolment where id = p_enrolment;
  if not found then raise exception 'no such enrolment' using errcode = 'P0002'; end if;
  if not (app.can_edit_batch(e.batch_id) or (e.student_id = app.me())) then raise exception 'not allowed' using errcode = '42501'; end if;
  if e.status <> 'completed' then raise exception 'A certificate is issued once the course is marked completed.' using errcode = 'P0001'; end if;
  select code into v_code from public.certificate where enrolment_id = p_enrolment and revoked_at is null;
  if v_code is not null and e.student_id = app.me() then return v_code; end if;
  update public.certificate set revoked_at = now() where enrolment_id = p_enrolment and revoked_at is null;
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.certificate (enrolment_id, code, issued_by) values (p_enrolment, v_code, app.me());
  perform app.audit('issue_certificate', 'enrolment', p_enrolment::text, null, jsonb_build_object('code', v_code));
  return v_code;
end $$;

-- Public check page: name, programme, batch and dates only. Callable without signing in.
create function public.verify_certificate(p_code text)
returns table (student_name text, programme text, batch text, starts_on date, completed_on date, issued_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.full_name, g.title, b.name, b.starts_on, e.ended_on, c.issued_at
    from public.certificate c
    join public.enrolment e on e.id = c.enrolment_id
    join public.profile p on p.id = e.student_id
    join public.batch b on b.id = e.batch_id
    join public.programme g on g.id = b.programme_id
   where c.code = upper(trim(p_code)) and c.revoked_at is null and e.status = 'completed'
$$;

-- ---------------------------------------------------------------- join link

create table public.batch_join (
  batch_id    uuid primary key references public.batch(id) on delete cascade,
  code        text not null unique check (code ~ '^[a-z0-9]{8}$'),
  active      boolean not null default true,
  updated_at  timestamptz not null default now()
);
alter table public.batch_join enable row level security;
create policy read_join on public.batch_join for select to authenticated using (app.can_edit_batch(batch_id));

create function public.set_join_link(p_batch uuid, p_active boolean, p_new_code boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  if not app.can_edit_batch(p_batch) then raise exception 'not allowed' using errcode = '42501'; end if;
  v_code := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  insert into public.batch_join (batch_id, code, active) values (p_batch, v_code, p_active)
  on conflict (batch_id) do update set active = p_active,
    code = case when p_new_code then excluded.code else public.batch_join.code end, updated_at = now()
  returning code into v_code;
  perform app.audit('set_join_link', 'batch', p_batch::text, null, jsonb_build_object('active', p_active, 'new_code', p_new_code));
  return v_code;
end $$;

-- What the join page shows before signing in: the batch and partner name, nothing else.
create function public.join_info(p_code text)
returns table (batch text, partner text, programme text, open boolean)
language sql stable security definer set search_path = '' as $$
  select b.name, p.name, g.title, j.active and not b.archived and b.ends_on >= current_date
    from public.batch_join j join public.batch b on b.id = j.batch_id
    join public.partner_org p on p.id = b.partner_id join public.programme g on g.id = b.programme_id
   where j.code = lower(trim(p_code))
$$;

-- A signed-in person with no profile asks to join. Their email comes from their login.
create function public.request_join(p_code text, p_name text, p_phone text, p_background jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare v_batch uuid; v_email text; v_profile uuid; v_role public.app_role; v_status text;
begin
  select j.batch_id into v_batch from public.batch_join j join public.batch b on b.id = j.batch_id
   where j.code = lower(trim(p_code)) and j.active and not b.archived and b.ends_on >= current_date;
  if v_batch is null then raise exception 'This join link has expired or been switched off. Ask your teacher for a new one.' using errcode = 'P0001'; end if;
  select email into v_email from auth.users where id = auth.uid();
  if v_email is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select id, role into v_profile, v_role from public.profile where lower(email) = lower(v_email);
  if v_profile is not null and v_role <> 'student' then
    raise exception 'This account is already in Mera Safar as staff.' using errcode = 'P0001';
  end if;
  if v_profile is not null then
    select status into v_status from public.enrolment where student_id = v_profile and status in ('active','pending');
    if v_status = 'pending' then return 'already_requested'; end if;
    if v_status = 'active' then return 'already_in_batch'; end if;
  else
    insert into public.profile (email, full_name, role, partner_id, auth_user_id)
    values (lower(v_email), trim(p_name), 'student', app.batch_partner(v_batch), auth.uid()) returning id into v_profile;
  end if;
  if coalesce(trim(p_phone), '') <> '' then
    insert into public.student_detail (profile_id, phone) values (v_profile, app.norm_phone(p_phone))
    on conflict (profile_id) do update set phone = excluded.phone;
  end if;
  insert into public.enrolment (student_id, batch_id, status, background)
  values (v_profile, v_batch, 'pending', coalesce(p_background, '{}'::jsonb));
  insert into public.notification (profile_id, kind, title, link)
  select bt.teacher_id, 'join_request', trim(p_name) || ' asked to join', '/batch/' || v_batch || '/people'
    from public.batch_teacher bt where bt.batch_id = v_batch;
  insert into public.audit_event(actor_id, action, entity, entity_id, after)
  values (v_profile, 'request_join', 'batch', v_batch::text, jsonb_build_object('email', lower(v_email)));
  return 'requested';
end $$;

create function public.decide_join(p_enrolment uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.enrolment;
begin
  select * into e from public.enrolment where id = p_enrolment and status = 'pending' for update;
  if not found or not app.can_edit_batch(e.batch_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_approve then
    update public.enrolment set status = 'active' where id = p_enrolment;
    insert into public.notification (profile_id, kind, title, link)
    values (e.student_id, 'join_approved', 'You are in! Welcome to your batch.', '/student');
  else
    update public.enrolment set status = 'dropped', ended_on = current_date, ended_reason = 'Join request declined' where id = p_enrolment;
  end if;
  perform app.audit('decide_join', 'enrolment', p_enrolment::text, null, jsonb_build_object('approve', p_approve));
end $$;

-- A pending student sees only their own record; a pending place gives no batch access.
create or replace function app.can_see_batch(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case app.my_role()
    when 'ops' then true
    when 'super_admin' then true
    when 'placement' then true
    when 'teacher' then app.teaches(b)
    when 'partner' then exists (select 1 from public.batch where id = b and partner_id = app.my_partner())
    when 'student' then exists (select 1 from public.enrolment e where e.student_id = app.me() and e.batch_id = b
                                  and e.status in ('active','completed'))
    else false
  end
$$;

-- ---------------------------------------------------------------- second sign-in emails and access requests

create table public.profile_email (
  email       text primary key check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254 and email = lower(email)),
  profile_id  uuid not null references public.profile(id) on delete cascade,
  added_by    uuid references public.profile(id),
  created_at  timestamptz not null default now()
);
alter table public.profile_email enable row level security;
create policy read_profile_email on public.profile_email for select to authenticated using (app.is_staff() or profile_id = app.me());

create or replace function app.link_login() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profile set auth_user_id = new.id
   where auth_user_id is null and (lower(email) = lower(new.email)
      or id = (select profile_id from public.profile_email where email = lower(new.email)));
  return new;
end $$;

create function public.add_sign_in_email(p_profile uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(trim(p_email)); v_user uuid; v_linked uuid;
begin
  if not app.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.profile where lower(email) = v_email) then
    raise exception 'That email already belongs to someone in Mera Safar.' using errcode = 'P0001';
  end if;
  insert into public.profile_email (email, profile_id, added_by) values (v_email, p_profile, app.me());
  -- If they already signed in with it, link now.
  select id into v_user from auth.users where lower(email) = v_email;
  select auth_user_id into v_linked from public.profile where id = p_profile;
  if v_user is not null and v_linked is null then
    update public.profile set auth_user_id = v_user where id = p_profile;
  end if;
  delete from public.access_request where lower(email) = v_email;
  perform app.audit('add_sign_in_email', 'profile', p_profile::text, null, jsonb_build_object('email', v_email));
end $$;

create table public.access_request (
  email       text primary key,
  name        text check (length(name) <= 120),
  note        text check (length(note) <= 300),
  created_at  timestamptz not null default now()
);
alter table public.access_request enable row level security;
create policy staff_read_access_request on public.access_request for select to authenticated using (app.is_staff());

-- From the "not invited" page: once a day per email, ops are alerted.
create function public.request_access(p_name text, p_note text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_email text; v_last timestamptz;
begin
  select lower(email) into v_email from auth.users where id = auth.uid();
  if v_email is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if app.me() is not null then return 'already_in'; end if;
  select created_at into v_last from public.access_request where email = v_email;
  if v_last > now() - interval '1 day' then return 'already_asked'; end if;
  insert into public.access_request (email, name, note) values (v_email, left(trim(p_name), 120), left(trim(p_note), 300))
  on conflict (email) do update set name = excluded.name, note = excluded.note, created_at = now();
  perform app.notify_role(array['ops','super_admin']::public.app_role[], 'access_request',
    'Someone asked to be added', 'Signed in as ' || v_email, '/students?access=1');
  return 'asked';
end $$;

-- ---------------------------------------------------------------- attendance: dates and the 7-day edit window

alter table public.attendance_session
  add column taught_by uuid references public.profile(id),
  add column online    boolean not null default false;

drop function public.save_attendance(uuid, date, text, jsonb);
create function public.save_attendance(p_batch uuid, p_date date, p_topic text, p_marks jsonb, p_online boolean default false)
returns int
language plpgsql security definer set search_path = '' as $$
declare v_session uuid; v_count int; v_threshold int; r record; b public.batch;
begin
  if not app.can_edit_batch(p_batch) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into b from public.batch where id = p_batch;
  if p_date > current_date then raise exception 'You can''t take attendance for a future date.' using errcode = 'P0001'; end if;
  if p_date < b.starts_on or p_date > b.ends_on then
    raise exception 'That date is outside the batch (% to %).', to_char(b.starts_on, 'DD Mon YYYY'), to_char(b.ends_on, 'DD Mon YYYY') using errcode = 'P0001';
  end if;
  if not app.is_staff() and p_date < current_date - 7 then
    raise exception 'Classes more than 7 days ago can only be changed by TQC. Use Talk to Us or ask ops.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_marks) <> 'array' or jsonb_array_length(p_marks) > 300 then
    raise exception 'bad register' using errcode = '22023';
  end if;

  insert into public.attendance_session (batch_id, held_on, topic, created_by, taught_by, online)
  values (p_batch, p_date, nullif(trim(p_topic), ''), app.me(), app.me(), coalesce(p_online, false))
  on conflict (batch_id, held_on) do update set topic = coalesce(excluded.topic, public.attendance_session.topic),
    online = excluded.online
  returning id into v_session;

  insert into public.attendance_mark (session_id, student_id, status, marked_by)
  select v_session, (m->>'student')::uuid, m->>'status', app.me()
    from jsonb_array_elements(p_marks) m
   where exists (select 1 from public.enrolment e
                  where e.student_id = (m->>'student')::uuid and e.batch_id = p_batch and e.status = 'active')
  on conflict (session_id, student_id) do update
     set status = excluded.status, marked_by = excluded.marked_by, marked_at = now();
  get diagnostics v_count = row_count;
  perform app.audit('save_attendance', 'batch', p_batch::text, null, jsonb_build_object('date', p_date, 'marks', v_count));

  v_threshold := coalesce((select value::text::int from public.app_setting where key = 'attendance.threshold_percent'), 75);
  for r in select a.student_id, a.percent from public.attendance_summary(p_batch, current_date) a
            where a.sessions >= 4 and a.percent < v_threshold loop
    if not exists (select 1 from public.notification n where n.profile_id = r.student_id
                    and n.kind = 'low_attendance' and n.created_at > now() - interval '7 days') then
      insert into public.notification (profile_id, kind, title, body, link)
      values (r.student_id, 'low_attendance', 'Your attendance is ' || r.percent || '%',
              'Try to attend every class this week. If something is making it hard to come, use Talk to Us and we will help.', '/student/attendance');
      insert into public.notification (profile_id, kind, title, body, link)
      select bt.teacher_id, 'low_attendance',
             (select full_name from public.profile where id = r.student_id) || '''s attendance is ' || r.percent || '%',
             null, '/batch/' || p_batch || '/attendance'
        from public.batch_teacher bt where bt.batch_id = p_batch;
    end if;
  end loop;
  return v_count;
end $$;

-- ---------------------------------------------------------------- interviews: a short drop doesn't use an attempt

create or replace function public.interview_allowance(p_student uuid, p_kind text)
returns table (used int, allowed int)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*)::int from public.interview_session s
      where s.student_id = p_student and s.kind = p_kind
        and (p_kind = 'technical' or s.state in ('scored','scoring')
             -- A running interview the student has answered counts; if it then drops
             -- in under 3 minutes without a report, the attempt is given back.
             or (exists (select 1 from public.interview_turn t where t.session_id = s.id and t.speaker = 'learner')
                 and (s.state = 'active' or coalesce(s.ended_at, now()) - s.started_at >= interval '3 minutes')))),
    coalesce((select (value #>> '{}')::int from public.app_setting where key = 'interview.max_attempts'), 2)
    + coalesce((select sum(extra)::int from public.interview_grant g where g.student_id = p_student and g.kind = p_kind), 0)
  where p_student = app.me() or app.can_see_profile(p_student)
$$;

-- ---------------------------------------------------------------- programmes

alter table public.programme add column active boolean not null default true,
  add column updated_at timestamptz not null default now();
drop policy staff_write_programme on public.programme;
create policy admin_write_programme on public.programme for all to authenticated using (app.is_founder()) with check (app.is_founder());

-- p_modules: [{"title":"...","hours":10,"topics":["..."]}]
create function public.save_programme(p_programme uuid, p_code text, p_title text, p_hours int, p_modules jsonb, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_programme;
begin
  if not app.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_modules) <> 'array' or jsonb_array_length(p_modules) > 60 then raise exception 'bad modules' using errcode = '22023'; end if;
  if p_programme is null then
    insert into public.programme (code, title, hours, modules) values (upper(trim(p_code)), trim(p_title), p_hours, p_modules) returning id into v_id;
  else
    if not p_active and exists (select 1 from public.batch where programme_id = p_programme and not archived and ends_on >= current_date) then
      raise exception 'Running batches use this programme. It can be retired once they end.' using errcode = 'P0001';
    end if;
    update public.programme set code = upper(trim(p_code)), title = trim(p_title), hours = p_hours, modules = p_modules,
      active = p_active, updated_at = now() where id = p_programme;
  end if;
  perform app.audit('save_programme', 'programme', v_id::text, null, jsonb_build_object('code', upper(trim(p_code)), 'active', p_active));
  return v_id;
end $$;

-- ---------------------------------------------------------------- TQC-wide holidays

create policy tqc_break on public.plan_break for all to authenticated
  using (is_tqc and app.is_staff()) with check (is_tqc and app.is_staff());
create policy read_tqc_break on public.plan_break for select to authenticated using (is_tqc and app.my_role() is not null);

-- ---------------------------------------------------------------- settings for the placement suggestion

create or replace function app.check_setting(p_key text, p_value jsonb) returns text
language plpgsql immutable set search_path = '' as $$
begin
  case
    when p_key in ('attendance.threshold_percent', 'placement.suggest_attendance', 'placement.suggest_handed_in') then
      if jsonb_typeof(p_value) <> 'number' or (p_value::text)::numeric not between 1 and 100 then return 'Enter a percentage from 1 to 100.'; end if;
    when p_key in ('placement.suggest_english') then
      if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') not in ('A2','B1','B2','C1') then return 'Choose A2, B1, B2 or C1.'; end if;
    when p_key in ('attendance.window_days') then
      if jsonb_typeof(p_value) <> 'number' or (p_value::text)::numeric not between 7 and 120 then return 'Enter 7 to 120 days.'; end if;
    when p_key in ('interview.max_attempts') then
      if jsonb_typeof(p_value) <> 'number' or (p_value::text)::numeric not between 1 and 10 then return 'Enter 1 to 10 attempts.'; end if;
    when p_key in ('plan.behind_threshold_weeks', 'support.response_days') then
      if jsonb_typeof(p_value) <> 'number' or (p_value::text)::numeric not between 1 and 30 then return 'Enter 1 to 30.'; end if;
    when p_key in ('tutor.daily_question_cap') then
      if jsonb_typeof(p_value) <> 'number' or (p_value::text)::numeric not between 0 and 500 then return 'Enter 0 to 500 questions.'; end if;
    when p_key in ('ai.monthly_cap_usd') then
      if jsonb_typeof(p_value) <> 'number' or (p_value::text)::numeric not between 0 and 10000 then return 'Enter 0 to 10,000 US dollars.'; end if;
    when p_key in ('interview.technical_url') then
      if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^https://[^\s]{4,250}$' then return 'Enter a full https:// web address.'; end if;
    when p_key like 'ai.model.%' then
      if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^claude-[a-z0-9-]{3,40}$' then return 'Enter a Claude model id, e.g. claude-haiku-5-5.'; end if;
    else
      return 'Unknown setting.';
  end case;
  return null;
end $$;
insert into public.app_setting (key, value) values
  ('placement.suggest_attendance', '75'), ('placement.suggest_handed_in', '80'), ('placement.suggest_english', '"B1"')
on conflict (key) do nothing;

-- ---------------------------------------------------------------- daily founder reminder

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('mera-safar-founder-reminder', '30 2 * * *', 'select app.remind_founders()');
  end if;
end $$;

-- ---------------------------------------------------------------- grants

revoke all on all functions in schema app from public;
grant execute on function app.can_edit_student(uuid), app.my_batch(), app.can_see_profile(uuid), app.can_handle_request(uuid), app.can_see_batch(uuid) to authenticated;
revoke all on function app.exit_form(uuid), app.remind_founders() from public, authenticated;

revoke all on function public.student_contact(uuid), public.save_student(uuid, text, text, text, date, text, text, text, text, text, text, boolean),
  public.end_enrolment(uuid, text, text), public.transfer_student(uuid, uuid, text),
  public.set_placement_ready(uuid, boolean, text), public.confirm_placement(uuid, boolean), public.impact_numbers(uuid),
  public.support_update(uuid, text, uuid, boolean), public.issue_certificate(uuid), public.verify_certificate(text),
  public.set_join_link(uuid, boolean, boolean), public.join_info(text), public.request_join(text, text, text, jsonb),
  public.decide_join(uuid, boolean), public.add_sign_in_email(uuid, text), public.request_access(text, text),
  public.save_attendance(uuid, date, text, jsonb, boolean), public.save_programme(uuid, text, text, int, jsonb, boolean) from public, anon;
grant execute on function public.student_contact(uuid), public.save_student(uuid, text, text, text, date, text, text, text, text, text, text, boolean),
  public.end_enrolment(uuid, text, text), public.transfer_student(uuid, uuid, text),
  public.set_placement_ready(uuid, boolean, text), public.confirm_placement(uuid, boolean), public.impact_numbers(uuid),
  public.support_update(uuid, text, uuid, boolean), public.issue_certificate(uuid), public.verify_certificate(text),
  public.set_join_link(uuid, boolean, boolean), public.join_info(text), public.request_join(text, text, text, jsonb),
  public.decide_join(uuid, boolean), public.add_sign_in_email(uuid, text), public.request_access(text, text),
  public.save_attendance(uuid, date, text, jsonb, boolean), public.save_programme(uuid, text, text, int, jsonb, boolean) to authenticated;
-- The certificate check and join preview are public pages.
grant execute on function public.verify_certificate(text), public.join_info(text) to anon;
