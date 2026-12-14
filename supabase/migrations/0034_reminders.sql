-- Reminders (PRD D57): a reminder before each class, assignment reminders a
-- set number of days before they're due, a teacher's "Remind now", and
-- delivery of alerts to phones (web push) and by email, as well as the bell.

-- ---------------------------------------------------------------- settings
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
    when p_key in ('ai.monthly_cap_inr') then
      if jsonb_typeof(p_value) <> 'number' or (p_value::text)::numeric not between 0 and 1000000 then return 'Enter 0 to 10,00,000 rupees.'; end if;
    when p_key in ('ai.inr_per_usd') then
      if jsonb_typeof(p_value) <> 'number' or (p_value::text)::numeric not between 50 and 200 then return 'Enter a rate from 50 to 200 rupees per dollar.'; end if;
    when p_key in ('ai.monthly_cap_usd') then
      if jsonb_typeof(p_value) <> 'number' or (p_value::text)::numeric not between 0 and 10000 then return 'Enter 0 to 10,000 US dollars.'; end if;
    when p_key in ('interview.technical_url') then
      if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^https://[^\s]{4,250}$' then return 'Enter a full https:// web address.'; end if;
    when p_key like 'ai.model.%' then
      if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^claude-[a-z0-9-]{3,40}$' then return 'Enter a Claude model id, e.g. claude-haiku-5-5.'; end if;
    when p_key in ('reminder.class_minutes_before') then
      if jsonb_typeof(p_value) <> 'number' or (p_value::text)::numeric not between 0 and 1440 then return 'Enter 0 to 1440 minutes (0 turns class reminders off).'; end if;
    when p_key in ('reminder.assignment_days_before') then
      if jsonb_typeof(p_value) <> 'number' or (p_value::text)::numeric not between 0 and 14 then return 'Enter 0 to 14 days (0 turns early reminders off).'; end if;
    else
      return 'Unknown setting.';
  end case;
  return null;
end $$;

insert into public.app_setting(key, value, updated_at)
values ('reminder.class_minutes_before', '60'::jsonb, now()), ('reminder.assignment_days_before', '1'::jsonb, now())
on conflict (key) do nothing;

create function app.setting_int(p_key text, p_default int) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value::text)::numeric::int from public.app_setting where key = p_key and jsonb_typeof(value) = 'number'), p_default)
$$;
revoke all on function app.setting_int(text, int) from public, anon, authenticated;

-- ---------------------------------------------------------------- delivery state
alter table public.notification
  add column delivered_at timestamptz,   -- push and email handled (or nothing to do)
  add column pushed_at    timestamptz,
  add column emailed_at   timestamptz;
-- Alerts made before this change count as handled, so nobody gets a flood of old ones.
update public.notification set delivered_at = now() where delivered_at is null;
create index notification_undelivered_idx on public.notification(created_at) where delivered_at is null;

-- A phone or browser that agreed to notifications (web push).
create table public.push_subscription (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profile(id) on delete cascade,
  endpoint    text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh      text not null check (length(p256dh) between 20 and 200),
  auth        text not null check (length(auth) between 8 and 100),
  user_agent  text check (length(user_agent) <= 300),
  created_at  timestamptz not null default now()
);
create index push_subscription_profile_idx on public.push_subscription(profile_id);
alter table public.push_subscription enable row level security;
revoke insert, update, delete, truncate on public.push_subscription from anon, authenticated;
create policy read_own_push on public.push_subscription for select to authenticated using (profile_id = app.me());

-- Each person's choice of channels. No row: both on.
create table public.notification_pref (
  profile_id  uuid primary key references public.profile(id) on delete cascade,
  push        boolean not null default true,
  email       boolean not null default true,
  updated_at  timestamptz not null default now()
);
alter table public.notification_pref enable row level security;
revoke insert, update, delete, truncate on public.notification_pref from anon, authenticated;
create policy read_own_pref on public.notification_pref for select to authenticated using (profile_id = app.me());

create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if app.me() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  insert into public.push_subscription (profile_id, endpoint, p256dh, auth, user_agent)
  values (app.me(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update set profile_id = excluded.profile_id, p256dh = excluded.p256dh,
    auth = excluded.auth, user_agent = excluded.user_agent, created_at = now();
end $$;

create function public.remove_push_subscription(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_subscription where endpoint = p_endpoint and profile_id = app.me()
$$;

create function public.set_notification_pref(p_push boolean, p_email boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if app.me() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  insert into public.notification_pref (profile_id, push, email) values (app.me(), p_push, p_email)
  on conflict (profile_id) do update set push = excluded.push, email = excluded.email, updated_at = now();
end $$;

revoke execute on function public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text),
  public.set_notification_pref(boolean, boolean) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text),
  public.set_notification_pref(boolean, boolean) to authenticated;

-- ---------------------------------------------------------------- class reminders
-- Run every 5 minutes. A class's reminder goes out once, when "class start minus
-- the lead time" falls in the last 15 minutes: to the batch's active students
-- and its teachers. Holidays and breaks (TQC, partner, batch, or the student's own) are skipped.
create function app.send_class_reminders() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_lead int := app.setting_int('reminder.class_minutes_before', 60);
  v_now timestamp := now() at time zone 'Asia/Kolkata';
  v_n int; v_total int := 0;
begin
  if v_lead <= 0 then return 0; end if;
  with due as (
    select b.id as batch_id, b.name as batch_name, s.id as slot_id, s.start_time, s.online,
           d::date as class_date, b.partner_id
      from public.batch_class_slot s
      join public.batch b on b.id = s.batch_id and not b.archived
      cross join lateral (select (v_now + make_interval(mins => v_lead))::date as d) x
     where extract(isodow from x.d) = s.weekday
       and x.d between b.starts_on and b.ends_on
       and (x.d + s.start_time) - make_interval(mins => v_lead) between v_now - interval '15 minutes' and v_now
       and not exists (select 1 from public.plan_break pb
                        where x.d between pb.starts_on and pb.ends_on
                          and pb.student_id is null
                          and (pb.is_tqc or pb.batch_id = b.id or pb.partner_id = b.partner_id))
  ), people as (
    select d.*, e.student_id as profile_id, true as is_student
      from due d join public.enrolment e on e.batch_id = d.batch_id and e.status = 'active'
     where not exists (select 1 from public.plan_break pb where pb.student_id = e.student_id
                        and d.class_date between pb.starts_on and pb.ends_on)
    union all
    select d.*, bt.teacher_id, false from due d join public.batch_teacher bt on bt.batch_id = d.batch_id
  )
  insert into public.notification (profile_id, kind, title, body, link)
  select p.profile_id, 'class_reminder',
         'Class at ' || to_char(p.start_time, 'HH12:MI AM') ||
           case when p.class_date = v_now::date then ' today' else ' on ' || to_char(p.class_date, 'Dy DD Mon') end,
         p.batch_name || case when p.online then '. Online on Google Meet: open QuestConnect and tap Join.' else '.' end,
         case when p.is_student then '/student/batch' else '/batch/' || p.batch_id end
           || '#class-' || to_char(p.class_date, 'YYYYMMDD') || '-' || left(p.slot_id::text, 8)
    from people p
    join public.profile pr on pr.id = p.profile_id and pr.active
   where not exists (select 1 from public.notification n where n.profile_id = p.profile_id and n.kind = 'class_reminder'
                      and n.link like '%#class-' || to_char(p.class_date, 'YYYYMMDD') || '-' || left(p.slot_id::text, 8));
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;
  return v_total;
end $$;

-- ---------------------------------------------------------------- assignment reminders
-- Run every hour. Students who haven't handed in get one reminder when the
-- assignment is due within the set number of days (counted in India's calendar),
-- and one when it becomes overdue.
create or replace function app.send_due_reminders() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_days int := app.setting_int('reminder.assignment_days_before', 1);
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_n int; v_sent int := 0;
begin
  with due as (
    select s.student_id, c.id as cw, c.title, c.due_at,
           ((c.due_at at time zone 'Asia/Kolkata')::date - v_today) as days_left,
           case when c.due_at < now() then 'overdue' else 'due_soon' end as kind
      from public.coursework c
      join public.submission s on s.coursework_id = c.id and s.state in ('assigned','missing')
      join public.enrolment e on e.student_id = s.student_id and e.batch_id = c.batch_id and e.status = 'active'
     where c.due_at is not null
       and c.due_at > now() - interval '2 days'
       and (c.due_at < now() or (v_days > 0 and (c.due_at at time zone 'Asia/Kolkata')::date - v_today <= v_days))
  )
  insert into public.notification (profile_id, kind, title, body, link)
  select d.student_id, d.kind,
         case when d.kind = 'overdue' then 'Overdue: '
              when d.days_left <= 0 then 'Due today: '
              when d.days_left = 1 then 'Due tomorrow: '
              else 'Due in ' || d.days_left || ' days: ' end || left(d.title, 120),
         case d.kind when 'overdue' then 'Hand it in as soon as you can. If you are stuck, ask the tutor or use Talk to Us.'
              else 'Due ' || to_char(d.due_at at time zone 'Asia/Kolkata', 'Dy DD Mon, HH12:MI AM') || '.' end,
         '/student#cw-' || d.cw
    from due d
   where not exists (select 1 from public.notification n
                      where n.profile_id = d.student_id and n.link = '/student#cw-' || d.cw
                        and (n.kind = d.kind or (d.kind = 'due_soon' and n.kind in ('due_24h','due_48h'))));
  get diagnostics v_n = row_count;
  v_sent := v_sent + v_n;
  return v_sent;
end $$;

-- A teacher (or anyone who manages the batch) reminds everyone who hasn't
-- handed in this assignment yet. At most once an hour per assignment.
create function public.remind_assignment_now(p_coursework uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare c public.coursework; v_n int;
begin
  select * into c from public.coursework where id = p_coursework;
  if not found or app.me() is null or not coalesce(app.can_edit_batch(c.batch_id), false) then
    raise exception 'You can''t send reminders for this batch.' using errcode = '42501';
  end if;
  if exists (select 1 from public.notification n where n.kind = 'assignment_nudge'
              and n.link = '/student#cw-' || c.id and n.created_at > now() - interval '1 hour') then
    raise exception 'A reminder for this assignment went out in the last hour. Try again later.' using errcode = 'P0001';
  end if;
  insert into public.notification (profile_id, kind, title, body, link)
  select s.student_id, 'assignment_nudge', 'Reminder: ' || left(c.title, 140),
         case when c.due_at is null then 'Your teacher is reminding you to hand this in.'
              when c.due_at < now() then 'This was due ' || to_char(c.due_at at time zone 'Asia/Kolkata', 'Dy DD Mon') || '. Hand it in as soon as you can.'
              else 'Due ' || to_char(c.due_at at time zone 'Asia/Kolkata', 'Dy DD Mon, HH12:MI AM') || '. Your teacher is reminding you to hand it in.' end,
         '/student#cw-' || c.id
    from public.submission s
    join public.enrolment e on e.student_id = s.student_id and e.batch_id = c.batch_id and e.status = 'active'
   where s.coursework_id = c.id and s.state in ('assigned','missing');
  get diagnostics v_n = row_count;
  insert into public.audit_event (actor_id, action, entity, entity_id, after)
  values (app.me(), 'remind_assignment', 'coursework', c.id::text, jsonb_build_object('students', v_n));
  return v_n;
end $$;
revoke execute on function public.remind_assignment_now(uuid) from public, anon;
grant execute on function public.remind_assignment_now(uuid) to authenticated;
revoke all on function app.send_class_reminders(), app.send_due_reminders() from public, anon, authenticated;

-- ---------------------------------------------------------------- delivery kick
-- Every minute, if alerts are waiting, ask the app to send them to phones and
-- email. The app's address and the shared secret live in Supabase Vault
-- (names notify_url and notify_secret), never in the code.
create function app.kick_delivery() returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  if not exists (select 1 from public.notification where delivered_at is null and created_at > now() - interval '6 hours') then
    return;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'notify_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'notify_secret';
  if v_url is null or v_secret is null then return; end if;
  perform net.http_post(url := v_url, headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret,
    'Content-Type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 20000);
end $$;
revoke all on function app.kick_delivery() from public, anon, authenticated;

-- Schedules (Supabase only; the local test database has neither extension).
do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('questconnect-class-reminders', '*/5 * * * *', 'select app.send_class_reminders()');
    perform cron.schedule('questconnect-deliver', '* * * * *', 'select app.kick_delivery()');
  end if;
end $do$;
