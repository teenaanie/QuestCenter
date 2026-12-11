-- 0009: the web-address check in 0008 used a repeat count above PostgreSQL's
-- limit of 255, so every technical-interview link was refused. Same check, valid count.

create or replace function app.check_setting(p_key text, p_value jsonb) returns text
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
      if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^https://[^\s]{4,250}$' then return 'Enter a full https:// web address.'; end if;
    when p_key like 'ai.model.%' then
      if jsonb_typeof(p_value) <> 'string' or (p_value #>> '{}') !~ '^claude-[a-z0-9-]{3,40}$' then return 'Enter a Claude model id, e.g. claude-haiku-5-5.'; end if;
    else
      return 'Unknown setting.';
  end case;
  return null;
end $$;
