-- A low-credit warning for the Claude account. Claude doesn't let an app read
-- its own balance, so the founder records the balance shown in the Claude
-- console whenever they add credit or check it (Settings), and the app
-- subtracts the Claude use it has logged since. The result is an estimate, shown
-- in Settings and raised as a bell alert when it falls below a set amount.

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
    when p_key in ('ai.credit_balance_inr') then
      if jsonb_typeof(p_value) <> 'number' or (p_value::text)::numeric not between 0 and 100000000 then return 'Enter the balance in rupees, 0 to 10,00,00,000.'; end if;
    when p_key in ('ai.credit_warn_inr') then
      if jsonb_typeof(p_value) <> 'number' or (p_value::text)::numeric not between 0 and 10000000 then return 'Enter 0 to 1,00,00,000 rupees.'; end if;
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

insert into public.app_setting(key, value, updated_at) values ('ai.credit_warn_inr', '500'::jsonb, now())
on conflict (key) do nothing;

-- Estimated credit left in rupees: the recorded balance minus the Claude use
-- logged since it was recorded. Null until a balance has been recorded.
create function app.ai_credit_left_inr() returns numeric
language plpgsql stable security definer set search_path = '' as $$
declare v_bal numeric; v_since timestamptz; v_rate numeric; v_usd numeric;
begin
  select (value #>> '{}')::numeric, updated_at into v_bal, v_since
    from public.app_setting where key = 'ai.credit_balance_inr' and jsonb_typeof(value) = 'number';
  if v_bal is null then return null; end if;
  select coalesce((select (value #>> '{}')::numeric from public.app_setting
                    where key = 'ai.inr_per_usd' and jsonb_typeof(value) = 'number'), 86) into v_rate;
  select coalesce(sum((u.input_tokens * p.input_per_mtok + u.output_tokens * p.output_per_mtok
                       + u.cached_tokens * p.cache_read_per_mtok) / 1000000.0), 0) into v_usd
    from public.ai_usage u
    join lateral (select * from public.ai_price p
                   where p.provider = u.provider and p.model = u.model and p.effective_from <= u.at::date
                   order by p.effective_from desc limit 1) p on true
   where u.provider = 'anthropic' and u.at >= v_since;
  return v_bal - v_usd * v_rate;
end $$;
revoke all on function app.ai_credit_left_inr() from public, anon, authenticated;

-- What Settings shows: only a super admin gets an answer.
create function public.ai_credit_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_left numeric; v_bal numeric; v_since timestamptz; v_warn numeric;
begin
  if app.my_role() is distinct from 'super_admin' then return null; end if;
  v_left := app.ai_credit_left_inr();
  if v_left is null then return null; end if;
  select (value #>> '{}')::numeric, updated_at into v_bal, v_since from public.app_setting where key = 'ai.credit_balance_inr';
  select coalesce((select (value #>> '{}')::numeric from public.app_setting where key = 'ai.credit_warn_inr' and jsonb_typeof(value) = 'number'), 500) into v_warn;
  return jsonb_build_object('left', round(v_left), 'recorded', v_bal, 'since', v_since, 'warn', v_warn);
end $$;
revoke execute on function public.ai_credit_status() from public, anon;
grant execute on function public.ai_credit_status() to authenticated;

-- The alert raiser now also knows "credit running low". Callers say only which
-- problem it is; for the low-credit one the database works out for itself
-- whether the estimate really is below the warning line, so it can't be faked.
create or replace function public.report_ai_problem(p_kind text) returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int; v_left numeric; v_warn numeric;
begin
  if app.me() is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_kind not in ('ai_credit', 'ai_cap', 'ai_credit_low') then
    raise exception 'Unknown AI problem.' using errcode = '22023';
  end if;
  if exists (select 1 from public.notification n
              where n.kind = p_kind and n.created_at > now() - interval '12 hours') then
    return 0;
  end if;
  if p_kind = 'ai_credit_low' then
    v_left := app.ai_credit_left_inr();
    select coalesce((select (value #>> '{}')::numeric from public.app_setting where key = 'ai.credit_warn_inr' and jsonb_typeof(value) = 'number'), 500) into v_warn;
    if v_left is null or v_left >= v_warn then return 0; end if;
  end if;
  insert into public.notification (profile_id, kind, title, body, link)
  select p.id, p_kind,
         case p_kind
           when 'ai_credit' then 'AI is paused: the Claude account is out of credit'
           when 'ai_credit_low' then 'AI credit is running low'
           else 'AI has reached this month''s budget' end,
         case p_kind
           when 'ai_credit' then 'Claude is refusing requests because the account balance is too low. Add credit at console.anthropic.com under Plans & Billing. Until then the tutor, interviews, translations and plan suggestions show a pause message.'
           when 'ai_credit_low' then 'About ₹' || to_char(greatest(round(v_left), 0), 'FM99,99,99,990') || ' is left on the Claude account, an estimate from the balance recorded in Settings minus the AI use since. Add credit at console.anthropic.com under Plans & Billing, then record the new balance in Settings.'
           else 'The monthly AI budget is used up, so the AI features are paused until next month or until the budget is raised in Settings.' end,
         case when p.role = 'super_admin' then '/admin/settings' else '/ops' end
    from public.profile p
   where p.role in ('super_admin', 'ops') and p.active;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
