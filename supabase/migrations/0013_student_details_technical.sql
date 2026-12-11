-- Student details (PRD FR-PROF-1) and the technical interview start (FR-MI-6, FR-MI-8).

-- ---------------------------------------------------------------- student details
-- The profile details the PRD asks for, alongside the contact details from 0011.
-- Degree, year and English level are also copied into the student's current
-- enrolment background, which the AI plan reads.
alter table public.student_detail
  add column degree        text check (length(degree) <= 80),
  add column stream        text check (length(stream) <= 80),
  add column year_of_study text check (length(year_of_study) <= 40),
  add column college       text check (length(college) <= 120),
  add column prior_skills  text check (length(prior_skills) <= 500),
  add column english_level text check (english_level in ('A1','A2','B1','B2','C1')),
  add column goals         text check (length(goals) <= 500),
  add column device        text check (device in ('own_smartphone','shared_phone','laptop','computer_lab')),
  add column connectivity  text check (connectivity in ('wifi','mobile_data','patchy'));

-- The student (for themselves) or staff who can edit them save the optional
-- details. Name, email and parent consent are not changed here.
create function public.save_student_details(p_student uuid, p_details jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d jsonb := coalesce(p_details, '{}'::jsonb);
  t text;
  v_dob date;
  old public.student_detail;
begin
  if not exists (select 1 from public.profile where id = p_student and role = 'student') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_student <> app.me() and not app.can_edit_student(p_student) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  t := nullif(trim(d->>'date_of_birth'), '');
  v_dob := case when t ~ '^\d{4}-\d{2}-\d{2}$' then t::date end;
  select * into old from public.student_detail where profile_id = p_student;

  insert into public.student_detail (profile_id, updated_by) values (p_student, app.me())
  on conflict (profile_id) do nothing;
  update public.student_detail set
    phone          = app.norm_phone(d->>'phone'),
    date_of_birth  = v_dob,
    guardian_name  = nullif(trim(d->>'guardian_name'), ''),
    guardian_phone = app.norm_phone(d->>'guardian_phone'),
    address_line   = nullif(trim(d->>'address_line'), ''),
    city           = nullif(trim(d->>'city'), ''),
    state          = nullif(trim(d->>'state'), ''),
    pin            = nullif(trim(d->>'pin'), ''),
    degree         = nullif(trim(d->>'degree'), ''),
    stream         = nullif(trim(d->>'stream'), ''),
    year_of_study  = nullif(trim(d->>'year_of_study'), ''),
    college        = nullif(trim(d->>'college'), ''),
    prior_skills   = nullif(trim(d->>'prior_skills'), ''),
    english_level  = nullif(d->>'english_level', ''),
    goals          = nullif(trim(d->>'goals'), ''),
    device         = nullif(d->>'device', ''),
    connectivity   = nullif(d->>'connectivity', ''),
    updated_at = now(), updated_by = app.me()
  where profile_id = p_student;

  -- Keep the plan's view of the student in step.
  update public.enrolment e set background = e.background
      || jsonb_strip_nulls(jsonb_build_object(
           'degree', nullif(trim(d->>'degree'), ''),
           'year', nullif(trim(d->>'year_of_study'), ''),
           'english_level', nullif(d->>'english_level', '')))
  where e.student_id = p_student and e.status in ('active','pending');

  perform app.audit('save_student_details', 'profile', p_student::text,
    case when old.profile_id is null then null else jsonb_build_object('phone', old.phone, 'date_of_birth', old.date_of_birth) end,
    jsonb_build_object('fields', (select jsonb_agg(k) from jsonb_object_keys(d) k)));
end $$;

-- Staff who can edit the student record (or clear) that a parent has consented.
create function public.record_parent_consent(p_student uuid, p_recorded boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_student = app.me() or not app.can_edit_student(p_student)
     or not exists (select 1 from public.profile where id = p_student and role = 'student') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.student_detail (profile_id, parent_consent_on, updated_by)
  values (p_student, case when p_recorded then current_date end, app.me())
  on conflict (profile_id) do update set
    parent_consent_on = case when p_recorded then coalesce(public.student_detail.parent_consent_on, current_date) end,
    updated_at = now(), updated_by = app.me();
  perform app.audit('record_parent_consent', 'profile', p_student::text, null, jsonb_build_object('recorded', p_recorded));
end $$;

revoke all on function public.save_student_details(uuid, jsonb), public.record_parent_consent(uuid, boolean) from public, anon;
grant execute on function public.save_student_details(uuid, jsonb), public.record_parent_consent(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- technical interview start
-- A technical attempt now counts when the student presses "Start" (FR-MI-8):
-- the session is created as 'started' and gets its score when staff enter it.
alter table public.interview_session drop constraint if exists interview_session_state_check;
alter table public.interview_session add constraint interview_session_state_check
  check (state in ('active','scoring','scored','unscored','abandoned','started'));

create function public.start_technical_interview() returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := app.me(); v_used int; v_allowed int; v_id uuid;
begin
  if app.my_role() <> 'student' then raise exception 'not allowed' using errcode = '42501'; end if;
  select used, allowed into v_used, v_allowed from public.interview_allowance(v_me, 'technical');
  if v_used >= v_allowed then
    raise exception 'You have used all your technical interview attempts. Your teacher can give you another one.' using errcode = 'P0001';
  end if;
  insert into public.interview_session (student_id, kind, topic_title, attempt_no, state)
  values (v_me, 'technical', 'Technical interview (NG)', least(v_used + 1, 20), 'started')
  returning id into v_id;
  perform app.audit('start_technical_interview', 'interview_session', v_id::text, null, jsonb_build_object('attempt', v_used + 1));
  return v_id;
end $$;
revoke all on function public.start_technical_interview() from public, anon;
grant execute on function public.start_technical_interview() to authenticated;

-- Staff enter the result: it goes on the student's oldest started attempt that
-- has no result yet; only if there is none (e.g. taken before this change) is a
-- new attempt created.
create or replace function public.record_technical_result(p_student uuid, p_percent int, p_band text, p_notes text, p_taken_on date)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_n int;
begin
  if not app.can_manage_interviews(p_student) then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.profile where id = p_student and role = 'student') then
    raise exception 'not a student' using errcode = '22023';
  end if;
  select id into v_id from public.interview_session
   where student_id = p_student and kind = 'technical' and state = 'started'
   order by started_at limit 1 for update;
  if v_id is not null then
    update public.interview_session set state = 'scored', percent = p_percent, band = left(p_band, 60), notes = p_notes,
      ended_at = coalesce(p_taken_on::timestamptz, now()), verified = true, entered_by = app.me()
    where id = v_id;
  else
    select count(*)::int + 1 into v_n from public.interview_session where student_id = p_student and kind = 'technical';
    insert into public.interview_session (student_id, kind, topic_title, attempt_no, state, started_at, ended_at,
                                          percent, band, notes, verified, entered_by)
    values (p_student, 'technical', 'Technical interview (NG)', least(v_n, 20), 'scored',
            coalesce(p_taken_on, current_date)::timestamptz, coalesce(p_taken_on, current_date)::timestamptz,
            p_percent, left(p_band, 60), p_notes, true, app.me())
    returning id into v_id;
  end if;
  insert into public.audit_event(actor_id, action, entity, entity_id, before, after)
  values (app.me(), 'record_technical_result', 'interview_session', v_id::text, null,
          jsonb_build_object('student', p_student, 'percent', p_percent, 'band', p_band));
  return v_id;
end $$;
