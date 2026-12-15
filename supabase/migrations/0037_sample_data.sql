-- 0037_sample_data: mark sample (demo) data so it can be told apart from real
-- data now and removed in one step at go-live (Phase 2).
--   * people: sample when their email is on a made-up domain (automatic, so
--     test accounts and test-created people are always caught);
--   * partners and batches: an is_sample flag; a batch under a sample partner
--     is sample automatically.
-- On the live project it also moves the demo away from the real partner
-- Panaah: the demo batch becomes "Sample Data Analytics 2026-27" under a new
-- "Sample NGO" partner (with the demo partner users, contacts and teachers),
-- and a clean real "Panaah Data Analytics 2026-27" batch takes over the
-- Google Classroom link. On a fresh database (tests) that step does nothing.

alter table public.partner_org add column is_sample boolean not null default false;
alter table public.batch add column is_sample boolean not null default false;
alter table public.profile add column is_sample boolean
  generated always as (lower(email) ~ '@(example\.(org|com)|demo\.(questconnect|merasafar)\.example)$') stored;

create or replace function app.batch_sample_default() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.partner_org where id = new.partner_id and is_sample) then
    new.is_sample := true;
  end if;
  return new;
end $$;
create trigger batch_sample_default before insert or update of partner_id on public.batch
  for each row execute function app.batch_sample_default();

-- Impact numbers can leave sample batches out (founder dashboard switch).
drop function public.impact_numbers(uuid);
create function public.impact_numbers(p_partner uuid default null, p_real_only boolean default false)
returns jsonb language sql stable security definer set search_path = '' as $$
  with e as (
    select en.* from public.enrolment en join public.batch b on b.id = en.batch_id
     where en.status <> 'pending' and (p_partner is null or b.partner_id = p_partner)
       and (not p_real_only or not b.is_sample)
  ), latest as (
    select distinct on (pi.student_id) pi.student_id, pi.stage, pi.monthly_salary_inr, pi.confirmed_at
      from public.placement_interview pi where pi.student_id in (select student_id from e)
     order by pi.student_id, pi.held_on desc, pi.updated_at desc
  ), placed_all as (
    select * from latest where stage = 'placed' and confirmed_at is not null
  ), placed as (
    -- The placement rate is placed / completed, so only completed students count
    -- here; a student placed before finishing shows in placed_any instead.
    select * from placed_all where student_id in (select student_id from e where status = 'completed')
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
    'placed_any', (select count(*) from placed_all),
    'salary_avg', (select round(avg(monthly_salary_inr)) from placed_all where monthly_salary_inr is not null),
    'salary_median', (select percentile_cont(0.5) within group (order by monthly_salary_inr) from placed_all where monthly_salary_inr is not null),
    'english_students', (select count(*) from english where best_pct is not null),
    'english_gain_avg', (select round(avg(best_pct - first_pct)) from english where first_pct is not null)
  ) end
$$;
revoke all on function public.impact_numbers(uuid, boolean) from public, anon;
grant execute on function public.impact_numbers(uuid, boolean) to authenticated;

-- Live-only move (guarded: needs the demo batch to still sit under Panaah).
do $$
declare
  v_old uuid := 'ab49c335-d443-42ee-b5bf-b6095f502031';
  v_panaah uuid := (select id from public.partner_org where name = 'Panaah');
  v_sample uuid; v_real uuid;
begin
  if v_panaah is null or not exists (select 1 from public.batch where id = v_old and partner_id = v_panaah) then
    return;
  end if;

  insert into public.partner_org (name, kind, active, is_sample)
  values ('Sample NGO', 'nonprofit', true, true) returning id into v_sample;

  update public.batch set name = 'Sample Data Analytics 2026-27', partner_id = v_sample, is_sample = true,
         location = replace(location, 'Panaah centre', 'Sample NGO centre')
   where id = v_old;

  insert into public.batch (partner_id, programme_id, name, starts_on, ends_on, planned_ends_on, plan_cadence)
  select v_panaah, programme_id, 'Panaah Data Analytics 2026-27', starts_on, ends_on, planned_ends_on, plan_cadence
    from public.batch where id = v_old
  returning id into v_real;

  -- Real course links go with the real batch too.
  insert into public.batch_resource (batch_id, kind, title, url, sort, active)
  select v_real, kind, title, url, sort, active from public.batch_resource where batch_id = v_old;

  -- The Google Classroom link and everything copied from it.
  update public.classroom_sync      set batch_id = v_real where batch_id = v_old;
  update public.classroom_topic     set batch_id = v_real where batch_id = v_old;
  update public.classroom_material  set batch_id = v_real where batch_id = v_old;
  update public.classroom_unmatched set batch_id = v_real where batch_id = v_old;
  update public.coursework          set batch_id = v_real where batch_id = v_old and source = 'classroom';

  -- Everyone and everything attached to Panaah so far is test data.
  update public.profile         set partner_id = v_sample where partner_id = v_panaah and is_sample;
  update public.partner_contact set partner_id = v_sample where partner_id = v_panaah;
  update public.partner_teacher set partner_id = v_sample where partner_id = v_panaah;
  update public.profile set full_name = replace(full_name, 'Panaah', 'Partner') where is_sample and full_name like '%Panaah%';
  update public.partner_contact set name = replace(name, 'Panaah', 'Partner')
   where partner_id = v_sample and name like '%Panaah%';

  -- The other demo batches and the sample college.
  update public.partner_org set is_sample = true where name = 'Sample Arts and Science College';
  update public.batch set is_sample = true
   where name in ('College Data Analytics 2026-28', 'TQC Python Cohort 1', 'Test 2027 Jan to Apr');

  insert into public.audit_event (actor_id, action, entity, entity_id, after)
  values (null, 'sample_data_split', 'batch', v_real::text,
          jsonb_build_object('sample_batch', v_old, 'sample_partner', v_sample));
end $$;
