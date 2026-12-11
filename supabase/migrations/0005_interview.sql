-- 0005_interview: mock interviews (PRD §6.8).
--   English: an AI practice interview copied from NayiDisha's coach. 2 attempts
--   (setting interview.max_attempts); a teacher or ops can grant extra ones.
--   Technical: a redirect to NG's tool; staff enter the result here for now.
--
-- Who sees what:
--   scores and reports  anyone who may see the student (app.can_see_profile)
--   the transcript      the student, their teachers, ops and super admin
-- All writes go through the functions below, except the student's own turns
-- while the interview is running.

create table public.interview_session (
  id           uuid primary key default gen_random_uuid(),
  student_id   uuid not null references public.profile(id) on delete cascade,
  kind         text not null check (kind in ('english','technical')),
  topic_id     text check (length(topic_id) <= 64),
  topic_title  text check (length(topic_title) <= 120),
  attempt_no   int  not null check (attempt_no between 1 and 20),
  state        text not null default 'active' check (state in ('active','scoring','scored','unscored','abandoned')),
  started_at   timestamptz not null default now(),
  ended_at     timestamptz,
  percent      int check (percent between 0 and 100),
  band         text check (length(band) <= 60),
  report       jsonb,
  -- false when the score was written from the student's own session: fine for
  -- a prototype, made tamper-proof once the server has a Supabase secret key.
  verified     boolean not null default false,
  entered_by   uuid references public.profile(id) on delete set null,
  notes        text check (length(notes) <= 2000),
  created_at   timestamptz not null default now()
);
create index interview_session_student_idx on public.interview_session(student_id, kind, created_at desc);
-- At most one running interview per student.
create unique index interview_one_active on public.interview_session(student_id) where state = 'active';

create table public.interview_turn (
  id                 uuid primary key default gen_random_uuid(),
  session_id         uuid not null references public.interview_session(id) on delete cascade,
  seq                int  not null check (seq between 0 and 200),
  speaker            text not null check (speaker in ('learner','partner')),
  text               text not null check (length(text) between 1 and 2000),
  elapsed_ms         int  not null check (elapsed_ms >= 0),
  input_mode         text not null default 'text' check (input_mode in ('voice','text','system')),
  disputed           boolean not null default false,
  generation         jsonb,
  timing             jsonb,
  client_message_id  uuid,
  created_at         timestamptz not null default now(),
  unique (session_id, seq),
  unique (session_id, client_message_id)
);

create table public.interview_grant (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.profile(id) on delete cascade,
  kind        text not null check (kind in ('english','technical')),
  extra       int  not null default 1 check (extra between 1 and 3),
  reason      text not null check (length(reason) between 3 and 300),
  granted_by  uuid references public.profile(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index interview_grant_student_idx on public.interview_grant(student_id, kind);

-- ---------------------------------------------------------------- helpers
create function app.can_see_transcript(s uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.interview_session x
    where x.id = s and (
      x.student_id = app.me()
      or (app.my_role() in ('teacher','ops','super_admin') and app.can_see_profile(x.student_id))))
$$;

-- May the caller manage this student's interviews (grant attempts, enter results)?
create function app.can_manage_interviews(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_staff()
      or (app.my_role() = 'teacher' and app.can_see_profile(p))
      or (app.my_role() = 'placement' and exists (select 1 from public.profile where id = p and role = 'student'))
$$;

-- Attempts used and allowed. An English attempt counts once the student has answered at least once.
create function public.interview_allowance(p_student uuid, p_kind text)
returns table (used int, allowed int)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*)::int from public.interview_session s
      where s.student_id = p_student and s.kind = p_kind
        and (p_kind = 'technical' or exists (select 1 from public.interview_turn t where t.session_id = s.id and t.speaker = 'learner'))),
    coalesce((select (value #>> '{}')::int from public.app_setting where key = 'interview.max_attempts'), 2)
    + coalesce((select sum(extra)::int from public.interview_grant g where g.student_id = p_student and g.kind = p_kind), 0)
  where p_student = app.me() or app.can_see_profile(p_student)
$$;

-- ---------------------------------------------------------------- row-level security
alter table public.interview_session enable row level security;
alter table public.interview_turn enable row level security;
alter table public.interview_grant enable row level security;

create policy read_interview_session on public.interview_session for select to authenticated
  using (app.can_see_profile(student_id));

create policy read_interview_turn on public.interview_turn for select to authenticated
  using (app.can_see_transcript(session_id));
-- The student's own running interview only, and only for 20 minutes after it started
-- (the interview itself ends at 15; this bounds the AI calls one session can cause).
create policy own_turn_insert on public.interview_turn for insert to authenticated
  with check (exists (
    select 1 from public.interview_session s
    where s.id = session_id and s.student_id = app.me() and s.state = 'active'
      and s.started_at > now() - interval '20 minutes'));

create policy read_interview_grant on public.interview_grant for select to authenticated
  using (app.can_see_profile(student_id));

-- ---------------------------------------------------------------- actions

-- A student starts (or resumes) an English interview. The opening line is the pack's.
create function public.start_interview(p_topic text, p_title text, p_opening text, p_first_subtopic text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := app.me(); v_id uuid; v_used int; v_allowed int;
begin
  if coalesce(app.my_role() <> 'student', true) then raise exception 'not allowed' using errcode = '42501'; end if;

  -- Resume one that is still running.
  select id into v_id from public.interview_session
   where student_id = v_me and state = 'active' and started_at > now() - interval '20 minutes';
  if found then return v_id; end if;
  update public.interview_session set state = 'abandoned', ended_at = now()
   where student_id = v_me and state = 'active';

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

-- The student marks one of their own lines "not what I said". It is left out of the feedback.
create function public.flag_interview_turn(p_turn uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.interview_turn t set disputed = true
    from public.interview_session s
   where t.id = p_turn and s.id = t.session_id and s.student_id = app.me() and t.speaker = 'learner';
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
end $$;

-- Running -> scoring. Returns false if it was not running (already finishing, or someone else's).
create function public.begin_interview_scoring(p_session uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.interview_session set state = 'scoring', ended_at = coalesce(ended_at, now())
   where id = p_session and student_id = app.me() and state in ('active','scoring');
  return found;
end $$;

-- Save the report. From the server's own key it is verified; from the student's session it is not.
create function public.save_interview_report(p_session uuid, p_state text, p_percent int, p_band text, p_report jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
-- The caller's API role, as Supabase's auth.role() reads it.
declare v_service boolean := coalesce(coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
  nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') = 'service_role', false);
begin
  if p_state not in ('scored','unscored') then raise exception 'bad state' using errcode = '22023'; end if;
  update public.interview_session
     set state = p_state, percent = p_percent, band = left(p_band, 60), report = p_report,
         verified = v_service, ended_at = coalesce(ended_at, now())
   where id = p_session and state = 'scoring' and (v_service or student_id = app.me());
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
end $$;

-- A teacher (of that student), placement or ops grants extra attempts. Audited; the student is told.
create function public.grant_interview_attempt(p_student uuid, p_kind text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not app.can_manage_interviews(p_student) then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.interview_grant (student_id, kind, extra, reason, granted_by)
  values (p_student, p_kind, 1, p_reason, app.me()) returning id into v_id;
  insert into public.audit_event(actor_id, action, entity, entity_id, before, after)
  values (app.me(), 'grant_interview_attempt', 'interview_grant', v_id::text, null,
          jsonb_build_object('student', p_student, 'kind', p_kind, 'reason', p_reason));
  insert into public.notification (profile_id, kind, title, body, link)
  values (p_student, 'interview', 'You have one more ' || p_kind || ' interview attempt', p_reason, '/student/interview');
end $$;

-- Staff enter a technical interview result (from NG, until an API exists). Audited.
create function public.record_technical_result(p_student uuid, p_percent int, p_band text, p_notes text, p_taken_on date)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_n int;
begin
  if not app.can_manage_interviews(p_student) then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.profile where id = p_student and role = 'student') then
    raise exception 'not a student' using errcode = '22023';
  end if;
  select count(*)::int + 1 into v_n from public.interview_session where student_id = p_student and kind = 'technical';
  insert into public.interview_session (student_id, kind, topic_title, attempt_no, state, started_at, ended_at,
                                        percent, band, notes, verified, entered_by)
  values (p_student, 'technical', 'Technical interview (NG)', least(v_n, 20), 'scored',
          coalesce(p_taken_on, current_date)::timestamptz, coalesce(p_taken_on, current_date)::timestamptz,
          p_percent, left(p_band, 60), p_notes, true, app.me())
  returning id into v_id;
  insert into public.audit_event(actor_id, action, entity, entity_id, before, after)
  values (app.me(), 'record_technical_result', 'interview_session', v_id::text, null,
          jsonb_build_object('student', p_student, 'percent', p_percent, 'band', p_band));
  return v_id;
end $$;

revoke all on function app.can_see_transcript(uuid) from public;
revoke all on function app.can_manage_interviews(uuid) from public;
grant execute on function app.can_see_transcript(uuid), app.can_manage_interviews(uuid) to authenticated;

revoke all on function public.interview_allowance(uuid, text) from public, anon;
revoke all on function public.start_interview(text, text, text, text) from public, anon;
revoke all on function public.flag_interview_turn(uuid) from public, anon;
revoke all on function public.begin_interview_scoring(uuid) from public, anon;
revoke all on function public.save_interview_report(uuid, text, int, text, jsonb) from public, anon;
revoke all on function public.grant_interview_attempt(uuid, text, text) from public, anon;
revoke all on function public.record_technical_result(uuid, int, text, text, date) from public, anon;
grant execute on function public.interview_allowance(uuid, text), public.start_interview(text, text, text, text),
  public.flag_interview_turn(uuid), public.begin_interview_scoring(uuid),
  public.save_interview_report(uuid, text, int, text, jsonb),
  public.grant_interview_attempt(uuid, text, text), public.record_technical_result(uuid, int, text, text, date)
  to authenticated;
grant execute on function public.save_interview_report(uuid, text, int, text, jsonb) to service_role;

insert into public.app_setting (key, value) values
  ('ai.model.interview_partner', '"claude-sonnet-5-5"'),
  ('ai.model.interview_evaluate', '"claude-opus-5-5"')
on conflict (key) do nothing;
