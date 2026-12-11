-- 0008_reports: settings rules, assignment reminders (PRD FR-GC-4), the Monday
-- "weekly report ready" notice (§6.12) and the schedules that run them.

-- ---------------------------------------------------------------- settings
-- Only known settings can be changed, each with a type and range check. AI
-- models and the AI budget are super admin only (PRD §4); ops can change the rest.
create function app.check_setting(p_key text, p_value jsonb) returns text
language plpgsql immutable set search_path = '' as $$
begin
  case
    when p_key in ('attendance.threshold_percent') then
      if jsonb_typeof(p_value) <> 'number' or (p_value::text)::numeric not between 1 and 100 then return 'Enter a percentage from 1 to 100.'; end if;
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
      if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^https://[^\s]{4,300}$' then return 'Enter a full https:// web address.'; end if;
    when p_key like 'ai.model.%' then
      if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^claude-[a-z0-9-]{3,40}$' then return 'Enter a Claude model id, e.g. claude-haiku-5-5.'; end if;
    else
      return 'Unknown setting.';
  end case;
  return null;
end $$;

create or replace function public.update_setting(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare old_value jsonb; v_problem text;
begin
  if not app.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_key like 'ai.%' and app.my_role() <> 'super_admin' then
    raise exception 'Only a super admin can change AI settings.' using errcode = 'P0001';
  end if;
  v_problem := app.check_setting(p_key, p_value);
  if v_problem is not null then raise exception '%', v_problem using errcode = 'P0001'; end if;
  select value into old_value from public.app_setting where key = p_key;
  insert into public.app_setting(key, value, updated_by, updated_at)
  values (p_key, p_value, app.me(), now())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_event(actor_id, action, entity, entity_id, before, after)
  values (app.me(), 'update_setting', 'app_setting', p_key, old_value, p_value);
end $$;

-- ---------------------------------------------------------------- reminders
-- Run every hour. Each reminder goes out once: 48 hours before, 24 hours
-- before, and once when it becomes overdue. Returns how many were sent.
create function app.send_due_reminders() returns int
language plpgsql security definer set search_path = '' as $$
declare v_sent int := 0; v_n int;
begin
  with due as (
    select s.student_id, c.id as cw, c.title, c.due_at,
           case when c.due_at < now() then 'overdue'
                when c.due_at <= now() + interval '24 hours' then 'due_24h'
                else 'due_48h' end as kind
      from public.coursework c
      join public.submission s on s.coursework_id = c.id and s.state in ('assigned','missing')
      join public.enrolment e on e.student_id = s.student_id and e.batch_id = c.batch_id and e.status = 'active'
     where c.due_at between now() - interval '2 days' and now() + interval '48 hours'
  )
  insert into public.notification (profile_id, kind, title, body, link)
  select d.student_id, d.kind,
         case d.kind when 'overdue' then 'Overdue: ' when 'due_24h' then 'Due tomorrow: ' else 'Due in 2 days: ' end || left(d.title, 120),
         case d.kind when 'overdue' then 'Hand it in as soon as you can. If you are stuck, ask the tutor or use Talk to Us.'
              else 'Due ' || to_char(d.due_at at time zone 'Asia/Kolkata', 'Dy DD Mon, HH12:MI AM') || '.' end,
         '/student#cw-' || d.cw
    from due d
   where not exists (select 1 from public.notification n
                      where n.profile_id = d.student_id and n.kind = d.kind and n.link = '/student#cw-' || d.cw);
  get diagnostics v_n = row_count;
  v_sent := v_sent + v_n;
  return v_sent;
end $$;

-- Run on Monday morning: tell everyone their weekly report is ready.
create function app.announce_weekly_reports() returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int; v_week text := to_char(now() at time zone 'Asia/Kolkata', 'IYYY-IW');
begin
  insert into public.notification (profile_id, kind, title, body, link)
  select p.id, 'weekly_report', 'Your weekly report is ready',
         'See how the week went and what to focus on next.', '/report?week=' || v_week
    from public.profile p
   where p.active
     and not exists (select 1 from public.notification n where n.profile_id = p.id and n.kind = 'weekly_report'
                      and n.link = '/report?week=' || v_week);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function app.send_due_reminders(), app.announce_weekly_reports() from public, anon, authenticated;
revoke all on function app.check_setting(text, jsonb) from public;
grant execute on function app.check_setting(text, jsonb) to authenticated;

-- ---------------------------------------------------------------- schedules
-- pg_cron is on Supabase; the local test database may not have it, so this is skipped there.
do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('mera-safar-due-reminders', '7 * * * *', 'select app.send_due_reminders()');
    -- 02:30 UTC is 08:00 in India.
    perform cron.schedule('mera-safar-weekly-reports', '30 2 * * 1', 'select app.announce_weekly_reports()');
  end if;
end $do$;
