-- 0018: placement fixes from the final audit.
--  1. Only placement, ops and founders can confirm a job outcome; anyone else's
--     insert never carries a confirmation, and changing what was confirmed clears it.
--  2. Partner admins can log job interviews for their own students (D19).
--  3. "Placed %" counts only completed students, so it can't pass 100%.
--  4. A dropped English interview is timed to its last answer, so the
--     "under 3 minutes doesn't count" rule works when the student comes back later.

-- ---------------------------------------------------------------- 1. confirmation
create or replace function app.on_placement_edit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- No signed-in user: migrations and seed scripts.
  if app.me() is null then return new; end if;
  if app.my_role() in ('placement','ops','super_admin') then return new; end if;
  if tg_op = 'INSERT' then
    new.confirmed_by := null; new.confirmed_at := null;
  elsif app.my_role() = 'student'
     or new.stage is distinct from old.stage
     or new.company is distinct from old.company
     or new.monthly_salary_inr is distinct from old.monthly_salary_inr
     or new.joining_on is distinct from old.joining_on then
    new.confirmed_by := null; new.confirmed_at := null;
  else
    -- Other edits (notes, dates of the round) keep the confirmation as it was; nobody else can set it.
    new.confirmed_by := old.confirmed_by; new.confirmed_at := old.confirmed_at;
  end if;
  return new;
end $$;
drop trigger if exists placement_interview_unconfirm on public.placement_interview;
create trigger placement_interview_unconfirm before insert or update on public.placement_interview
  for each row execute function app.on_placement_edit();

-- ---------------------------------------------------------------- 2. who can log
create or replace function app.can_log_placement(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p = app.me() and app.my_role() = 'student'
      or app.my_role() in ('ops','super_admin','placement')
      or exists (select 1 from public.enrolment e where e.student_id = p and e.status = 'active' and app.teaches(e.batch_id))
      or (app.my_role() = 'partner' and app.my_partner_level() = 'admin' and exists (
            select 1 from public.enrolment e join public.batch b on b.id = e.batch_id
             where e.student_id = p and e.status in ('active','completed') and b.partner_id = app.my_partner()))
$$;

-- ---------------------------------------------------------------- 3. impact numbers
create or replace function public.impact_numbers(p_partner uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with e as (
    select en.* from public.enrolment en join public.batch b on b.id = en.batch_id
     where en.status <> 'pending' and (p_partner is null or b.partner_id = p_partner)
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

-- ---------------------------------------------------------------- 4. dropped interviews
-- When an interview is left running (network, battery), it ends at its last answer,
-- not at the moment the student comes back.
create or replace function app.last_answer_at(s uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select coalesce((select max(t.created_at) from public.interview_turn t where t.session_id = s),
                  (select started_at from public.interview_session where id = s))
$$;

create or replace function public.start_interview(p_topic text, p_title text, p_opening text, p_first_subtopic text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := app.me(); v_id uuid; v_used int; v_allowed int;
begin
  if coalesce(app.my_role() <> 'student', true) then raise exception 'not allowed' using errcode = '42501'; end if;

  -- Resume one that is still running.
  select id into v_id from public.interview_session
   where student_id = v_me and state = 'active' and started_at > now() - interval '20 minutes';
  if found then return v_id; end if;
  update public.interview_session s set state = 'abandoned', ended_at = app.last_answer_at(s.id)
   where s.student_id = v_me and s.state = 'active';

  select used, allowed into v_used, v_allowed from public.interview_allowance(v_me, 'english');
  if v_used >= v_allowed then
    raise exception 'You have used all % English interview attempts. Ask your teacher if you need another.', v_allowed using errcode = 'P0001';
  end if;

  insert into public.interview_session (student_id, kind, topic_id, topic_title, attempt_no)
  values (v_me, 'english', left(p_topic, 64), left(p_title, 120), v_used + 1)
  returning id into v_id;
  insert into public.interview_turn (session_id, seq, speaker, text, elapsed_ms, input_mode, generation)
  values (v_id, 0, 'partner', left(p_opening, 2000), 0, 'system',
          jsonb_build_object('subtopic_index', 0, 'subtopic_id', p_first_subtopic, 'move', 'ask_subtopic', 'origin', 'pack'));
  return v_id;
end $$;

-- A running session counts as an attempt while it's live (20 minutes); a stale one
-- is judged by how long it actually ran, up to its last answer.
create or replace function public.interview_allowance(p_student uuid, p_kind text)
returns table (used int, allowed int)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*)::int from public.interview_session s
      where s.student_id = p_student and s.kind = p_kind
        and (p_kind = 'technical' or s.state in ('scored','scoring')
             or (exists (select 1 from public.interview_turn t where t.session_id = s.id and t.speaker = 'learner')
                 and ((s.state = 'active' and s.started_at > now() - interval '20 minutes')
                      or coalesce(s.ended_at, app.last_answer_at(s.id)) - s.started_at >= interval '3 minutes')))),
    coalesce((select (value #>> '{}')::int from public.app_setting where key = 'interview.max_attempts'), 2)
    + coalesce((select sum(extra)::int from public.interview_grant g where g.student_id = p_student and g.kind = p_kind), 0)
  where p_student = app.me() or app.can_see_profile(p_student)
$$;

revoke all on function app.last_answer_at(uuid) from public, anon;
grant execute on function app.can_log_placement(uuid), app.last_answer_at(uuid) to authenticated;
