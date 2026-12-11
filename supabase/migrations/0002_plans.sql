-- 0002_plans: learning plans (batch plan plus per-student adjustments),
-- plan units, student progress, holiday and exam breaks, and AI spend helpers.
--
-- Dates are not stored on units. They are worked out when read, from the plan's
-- start date, its cadence and the breaks that apply, so adding a break shifts
-- every later unit automatically (PRD FR-PLAN-5).

create table public.learning_plan (
  id            uuid primary key default gen_random_uuid(),
  batch_id      uuid not null references public.batch(id) on delete cascade,
  -- null = the batch plan; set = that student's adjusted plan.
  student_id    uuid references public.profile(id) on delete cascade,
  status        text not null default 'draft' check (status in ('draft','approved','archived')),
  cadence       text not null check (cadence in ('weekly','monthly')),
  starts_on     date not null,
  source        text not null check (source in ('ai','template','manual','adjusted')),
  model         text,
  prompt_version text,
  summary       text check (length(summary) <= 2000),
  created_by    uuid references public.profile(id),
  approved_by   uuid references public.profile(id),
  approved_at   timestamptz,
  created_at    timestamptz not null default now()
);
-- At most one draft and one approved plan per batch, and per student. A new
-- draft can be prepared while students keep following the approved plan.
create unique index learning_plan_one_batch_plan on public.learning_plan(batch_id, status) where student_id is null and status <> 'archived';
create unique index learning_plan_one_student_plan on public.learning_plan(batch_id, student_id, status) where student_id is not null and status <> 'archived';

create table public.plan_unit (
  id            uuid primary key default gen_random_uuid(),
  plan_id       uuid not null references public.learning_plan(id) on delete cascade,
  seq           int  not null check (seq between 1 and 200),
  title         text not null check (length(title) between 1 and 160),
  module_title  text check (length(module_title) <= 160),
  topics        jsonb not null default '[]'::jsonb,
  outcomes      jsonb not null default '[]'::jsonb,
  tips          text check (length(tips) <= 1000),
  -- For adjusted plans: why this unit differs from the batch plan.
  change_note   text check (length(change_note) <= 300),
  unique (plan_id, seq)
);

create table public.plan_progress (
  student_id  uuid not null references public.profile(id) on delete cascade,
  unit_id     uuid not null references public.plan_unit(id) on delete cascade,
  status      text not null check (status in ('in_progress','done')),
  updated_at  timestamptz not null default now(),
  primary key (student_id, unit_id)
);

-- Breaks apply to a whole organisation, a batch, or one student.
create table public.plan_break (
  id          uuid primary key default gen_random_uuid(),
  partner_id  uuid references public.partner_org(id) on delete cascade,
  batch_id    uuid references public.batch(id) on delete cascade,
  student_id  uuid references public.profile(id) on delete cascade,
  kind        text not null check (kind in ('holiday','exam','other')),
  label       text not null check (length(label) between 1 and 80),
  starts_on   date not null,
  ends_on     date not null check (ends_on >= starts_on),
  created_by  uuid references public.profile(id),
  created_at  timestamptz not null default now(),
  check (num_nonnulls(partner_id, batch_id, student_id) = 1)
);
create index plan_break_batch_idx on public.plan_break(batch_id);

-- ---------------------------------------------------------------- helpers

-- Teachers of the batch, ops and super admin may change its plans and breaks.
create function app.can_edit_batch(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_staff() or app.teaches(b)
$$;

create function app.can_see_plan(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.learning_plan lp
    where lp.id = p and (
      app.can_edit_batch(lp.batch_id)
      or (lp.status = 'approved' and app.can_see_batch(lp.batch_id)
          and (lp.student_id is null or app.can_see_profile(lp.student_id)))
    ))
$$;

create function app.can_edit_plan(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.learning_plan lp where lp.id = p and app.can_edit_batch(lp.batch_id))
$$;

revoke all on all functions in schema app from public;
grant execute on all functions in schema app to authenticated;

-- ---------------------------------------------------------------- row-level security

alter table public.learning_plan enable row level security;
alter table public.plan_unit     enable row level security;
alter table public.plan_progress enable row level security;
alter table public.plan_break    enable row level security;

create policy read_plan on public.learning_plan for select to authenticated using (app.can_see_plan(id));
create policy write_plan on public.learning_plan for all to authenticated
  using (app.can_edit_batch(batch_id)) with check (app.can_edit_batch(batch_id));

create policy read_unit on public.plan_unit for select to authenticated using (app.can_see_plan(plan_id));
create policy write_unit on public.plan_unit for all to authenticated
  using (app.can_edit_plan(plan_id)) with check (app.can_edit_plan(plan_id));

create policy read_progress on public.plan_progress for select to authenticated using (app.can_see_profile(student_id));
create policy own_progress on public.plan_progress for all to authenticated
  using (student_id = app.me()) with check (student_id = app.me());

create policy read_break on public.plan_break for select to authenticated using (
  (batch_id is not null and app.can_see_batch(batch_id))
  or (student_id is not null and app.can_see_profile(student_id))
  or (partner_id is not null and app.my_role() is not null)
);
create policy write_break on public.plan_break for all to authenticated
  using (
    app.is_staff()
    or (batch_id is not null and app.teaches(batch_id))
    or (student_id is not null and exists (
          select 1 from public.enrolment e where e.student_id = plan_break.student_id and e.status = 'active' and app.teaches(e.batch_id)))
  )
  with check (
    app.is_staff()
    or (batch_id is not null and app.teaches(batch_id))
    or (student_id is not null and exists (
          select 1 from public.enrolment e where e.student_id = plan_break.student_id and e.status = 'active' and app.teaches(e.batch_id)))
  );

revoke all on all tables in schema public from anon;

-- ---------------------------------------------------------------- AI spend (checklist A7/A8)

-- Total AI cost this calendar month, in USD, from the usage log and price table.
-- Callable by any signed-in user so the app can enforce the cap before a call;
-- it returns one number, never anyone's rows.
create function public.ai_month_spend_usd() returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(
    (u.input_tokens * p.input_per_mtok + u.output_tokens * p.output_per_mtok + u.cached_tokens * p.cache_read_per_mtok) / 1000000.0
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

-- How many AI calls of one kind the caller made today (India time), for per-student daily caps.
create function public.my_ai_calls_today(p_job text) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.ai_usage
  where profile_id = app.me() and job = p_job and purpose = 'live'
    and at >= (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')
$$;
revoke all on function public.my_ai_calls_today(text) from public, anon;
grant execute on function public.my_ai_calls_today(text) to authenticated;

-- Approve a draft: the previous approved plan is archived, and the change is audited.
create function public.approve_plan(p_plan uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.learning_plan;
begin
  select * into v from public.learning_plan where id = p_plan for update;
  if not found then raise exception 'no such plan' using errcode = 'P0002'; end if;
  if not app.can_edit_batch(v.batch_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v.status <> 'draft' then raise exception 'only a draft can be approved' using errcode = '22023'; end if;
  update public.learning_plan set status = 'archived'
   where batch_id = v.batch_id and status = 'approved'
     and student_id is not distinct from v.student_id;
  update public.learning_plan set status = 'approved', approved_by = app.me(), approved_at = now() where id = p_plan;
  insert into public.audit_event(actor_id, action, entity, entity_id, after)
  values (app.me(), 'approve_plan', 'learning_plan', p_plan::text,
          jsonb_build_object('batch_id', v.batch_id, 'student_id', v.student_id));
end $$;
revoke all on function public.approve_plan(uuid) from public, anon;
grant execute on function public.approve_plan(uuid) to authenticated;

insert into public.app_setting (key, value) values
  ('ai.model.plan', '"claude-opus-5-5"'),
  ('ai.monthly_cap_usd', '25'),
  ('plan.behind_threshold_weeks', '2')
on conflict (key) do nothing;
