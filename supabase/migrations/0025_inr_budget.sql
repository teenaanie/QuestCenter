-- 0025: the AI budget is set and shown in rupees (testing feedback #19).
-- Spend is still logged in US dollars, as the providers bill; the app converts
-- at ai.inr_per_usd. ai.monthly_cap_usd stays as the fallback.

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
    else
      return 'Unknown setting.';
  end case;
  return null;
end $$;

insert into public.app_setting(key, value, updated_at)
values ('ai.inr_per_usd', '86'::jsonb, now()), ('ai.monthly_cap_inr', '2150'::jsonb, now())
on conflict (key) do nothing;
