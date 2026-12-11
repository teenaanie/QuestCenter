-- Sarvam voice for the English mock interview (copied from NayiDisha, PRD D36).
-- Speech is metered by audio length and characters, not tokens, so the usage log
-- and price table gain those two units and the monthly spend counts them.

alter table public.ai_usage
  add column audio_ms   int not null default 0 check (audio_ms >= 0),
  add column characters int not null default 0 check (characters >= 0);

alter table public.ai_price
  add column per_audio_hour numeric(12,4) not null default 0 check (per_audio_hour >= 0),
  add column per_mchar      numeric(12,4) not null default 0 check (per_mchar >= 0);

-- Sarvam's published prices (Dec 2026): Saaras speech-to-text Rs 30 an hour;
-- Bulbul v3 read-aloud Rs 30 per 10,000 characters. Stored in USD at about Rs 88
-- to the dollar, because the monthly cap is in USD. Check against
-- https://www.sarvam.ai/api-pricing before the pilot.
insert into public.ai_price (provider, model, input_per_mtok, output_per_mtok, per_audio_hour, per_mchar, effective_from) values
  ('sarvam', 'saaras:v3', 0, 0, 0.3400, 0,       '2026-12-01'),
  ('sarvam', 'bulbul:v3', 0, 0, 0,      34.1000, '2026-12-01')
on conflict (provider, model, effective_from) do nothing;

create or replace function public.ai_month_spend_usd() returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(
    (u.input_tokens * p.input_per_mtok + u.output_tokens * p.output_per_mtok + u.cached_tokens * p.cache_read_per_mtok) / 1000000.0
    + u.audio_ms / 3600000.0 * p.per_audio_hour
    + u.characters / 1000000.0 * p.per_mchar
  ), 0)
  from public.ai_usage u
  join lateral (
    select * from public.ai_price p
    where p.provider = u.provider and p.model = u.model and p.effective_from <= u.at::date
    order by p.effective_from desc limit 1
  ) p on true
  where u.at >= date_trunc('month', now())
$$;
revoke all on function public.ai_month_spend_usd() from public, anon;
grant execute on function public.ai_month_spend_usd() to authenticated;

-- How many voice calls a student may make in a day (speech-to-text pieces plus
-- read-aloud). A 15-minute interview uses about 40; this allows a few retries.
insert into public.app_setting (key, value) values ('interview.voice_daily_cap', '200'::jsonb)
on conflict (key) do nothing;
