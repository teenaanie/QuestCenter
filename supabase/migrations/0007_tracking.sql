-- 0007_tracking: attendance (PRD §6.7, replaces the Google Sheet), Classroom
-- assignments and grades (§6.6, read-only copy; sample data until Classroom is
-- connected) and the placement interview log (D22: student, teacher or staff
-- record real company interviews).

-- ---------------------------------------------------------------- attendance
create table public.attendance_session (
  id          uuid primary key default gen_random_uuid(),
  batch_id    uuid not null references public.batch(id) on delete cascade,
  held_on     date not null,
  topic       text check (length(topic) <= 160),
  created_by  uuid references public.profile(id),
  created_at  timestamptz not null default now(),
  unique (batch_id, held_on)
);

create table public.attendance_mark (
  session_id  uuid not null references public.attendance_session(id) on delete cascade,
  student_id  uuid not null references public.profile(id) on delete cascade,
  status      text not null check (status in ('present','late','absent','excused')),
  marked_by   uuid references public.profile(id),
  marked_at   timestamptz not null default now(),
  primary key (session_id, student_id)
);
create index attendance_mark_student_idx on public.attendance_mark(student_id);

alter table public.attendance_session enable row level security;
alter table public.attendance_mark enable row level security;
create policy see_sessions on public.attendance_session for select to authenticated using (app.can_see_batch(batch_id));
create policy see_marks on public.attendance_mark for select to authenticated using (app.can_see_profile(student_id));
-- Writes go through save_attendance only.

insert into public.app_setting (key, value) values
  ('attendance.threshold_percent', '75'),
  ('attendance.window_days', '28')
on conflict (key) do nothing;

-- Attendance over the rolling window. Late counts as attended; excused sessions
-- are left out of the count. Rows only for students the caller may see.
create function public.attendance_summary(p_batch uuid, p_until date default current_date)
returns table (student_id uuid, sessions int, attended int, percent int)
language sql stable security definer set search_path = '' as $$
  with win as (
    select coalesce((select value::text::int from public.app_setting where key = 'attendance.window_days'), 28) as days
  )
  select m.student_id,
         count(*) filter (where m.status <> 'excused')::int,
         count(*) filter (where m.status in ('present','late'))::int,
         case when count(*) filter (where m.status <> 'excused') = 0 then null
              else (100 * count(*) filter (where m.status in ('present','late'))
                    / count(*) filter (where m.status <> 'excused'))::int end
    from public.attendance_mark m
    join public.attendance_session s on s.id = m.session_id, win
   where s.batch_id = p_batch
     and s.held_on > p_until - win.days and s.held_on <= p_until
     and app.can_see_profile(m.student_id)
   group by m.student_id
$$;

-- Save one session's register (teacher of the batch or staff). p_marks is
-- [{ "student": uuid, "status": "present" }, ...]. Re-saving the same day
-- updates it, so a register taken offline and sent twice is harmless.
-- Students who drop below the threshold get one reminder a week, and their
-- teachers are told.
create function public.save_attendance(p_batch uuid, p_date date, p_topic text, p_marks jsonb)
returns int
language plpgsql security definer set search_path = '' as $$
declare v_session uuid; v_count int; v_threshold int; r record;
begin
  if not app.can_edit_batch(p_batch) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_date > current_date + 1 or p_date < current_date - 120 then
    raise exception 'Choose a date in the last four months.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_marks) <> 'array' or jsonb_array_length(p_marks) > 300 then
    raise exception 'bad register' using errcode = '22023';
  end if;

  insert into public.attendance_session (batch_id, held_on, topic, created_by)
  values (p_batch, p_date, nullif(trim(p_topic), ''), app.me())
  on conflict (batch_id, held_on) do update set topic = coalesce(excluded.topic, public.attendance_session.topic)
  returning id into v_session;

  insert into public.attendance_mark (session_id, student_id, status, marked_by)
  select v_session, (m->>'student')::uuid, m->>'status', app.me()
    from jsonb_array_elements(p_marks) m
   where exists (select 1 from public.enrolment e
                  where e.student_id = (m->>'student')::uuid and e.batch_id = p_batch and e.status = 'active')
  on conflict (session_id, student_id) do update
     set status = excluded.status, marked_by = excluded.marked_by, marked_at = now();
  get diagnostics v_count = row_count;

  v_threshold := coalesce((select value::text::int from public.app_setting where key = 'attendance.threshold_percent'), 75);
  for r in select a.student_id, a.percent from public.attendance_summary(p_batch, current_date) a
            where a.sessions >= 4 and a.percent < v_threshold loop
    if not exists (select 1 from public.notification n where n.profile_id = r.student_id
                    and n.kind = 'low_attendance' and n.created_at > now() - interval '7 days') then
      insert into public.notification (profile_id, kind, title, body, link)
      values (r.student_id, 'low_attendance', 'Your attendance is ' || r.percent || '%',
              'Try to attend every class this week. If something is making it hard to come, use Talk to Us and we will help.', '/student');
      insert into public.notification (profile_id, kind, title, body, link)
      select bt.teacher_id, 'low_attendance',
             (select full_name from public.profile where id = r.student_id) || '''s attendance is ' || r.percent || '%',
             null, '/batch/' || p_batch || '/attendance'
        from public.batch_teacher bt where bt.batch_id = p_batch;
    end if;
  end loop;
  return v_count;
end $$;

-- ---------------------------------------------------------------- assignments (Classroom copy)
create table public.coursework (
  id           uuid primary key default gen_random_uuid(),
  batch_id     uuid not null references public.batch(id) on delete cascade,
  source       text not null check (source in ('classroom','sample')),
  external_id  text check (length(external_id) <= 40),
  title        text not null check (length(title) between 1 and 200),
  kind         text not null default 'assignment' check (kind in ('assignment','project','quiz')),
  due_at       timestamptz,
  max_points   numeric check (max_points > 0),
  link         text check (link ~ '^https://'),
  synced_at    timestamptz not null default now(),
  unique (batch_id, source, external_id)
);

create table public.submission (
  coursework_id uuid not null references public.coursework(id) on delete cascade,
  student_id    uuid not null references public.profile(id) on delete cascade,
  state         text not null check (state in ('assigned','turned_in','returned','missing')),
  grade         numeric check (grade >= 0),
  late          boolean not null default false,
  updated_at    timestamptz not null default now(),
  primary key (coursework_id, student_id)
);
create index submission_student_idx on public.submission(student_id);

alter table public.coursework enable row level security;
alter table public.submission enable row level security;
create policy see_coursework on public.coursework for select to authenticated using (app.can_see_batch(batch_id));
create policy see_submissions on public.submission for select to authenticated using (app.can_see_profile(student_id));
-- Written only by the Classroom sync (service role) or the sample loader.

-- ---------------------------------------------------------------- placement interview log
create table public.placement_interview (
  id            uuid primary key default gen_random_uuid(),
  student_id    uuid not null references public.profile(id) on delete cascade,
  company       text not null check (length(company) between 1 and 120),
  role_title    text check (length(role_title) <= 120),
  held_on       date not null,
  stage         text not null check (stage in ('applied','interviewed','next_round','offer','joined','not_selected')),
  notes         text check (length(notes) <= 1000),
  entered_by    uuid references public.profile(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index placement_interview_student_idx on public.placement_interview(student_id, held_on desc);

alter table public.placement_interview enable row level security;
create policy see_placement_interviews on public.placement_interview for select to authenticated
  using (app.can_see_profile(student_id));

-- Students log their own; teachers of the student's batch and staff (ops,
-- placement, super admin) log for anyone they can see. Partners only read.
create function app.can_log_placement(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p = app.me() and app.my_role() = 'student'
      or app.my_role() in ('ops','super_admin','placement')
      or exists (select 1 from public.enrolment e where e.student_id = p and e.status = 'active' and app.teaches(e.batch_id))
$$;
create policy log_placement_interview on public.placement_interview for insert to authenticated
  with check (app.can_log_placement(student_id) and entered_by = app.me());
create policy edit_placement_interview on public.placement_interview for update to authenticated
  using (app.can_log_placement(student_id)) with check (app.can_log_placement(student_id));

revoke all on function app.can_log_placement(uuid) from public;
grant execute on function app.can_log_placement(uuid) to authenticated;
revoke all on function public.attendance_summary(uuid, date) from public, anon;
revoke all on function public.save_attendance(uuid, date, text, jsonb) from public, anon;
grant execute on function public.attendance_summary(uuid, date), public.save_attendance(uuid, date, text, jsonb) to authenticated;
