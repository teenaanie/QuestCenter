-- 0004_talk: Talk to Us (PRD §6.10): support requests with a reply thread,
-- ad hoc feedback forms that are anonymous to teachers, and in-app notifications.

-- ---------------------------------------------------------------- notifications
create table public.notification (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profile(id) on delete cascade,
  kind        text not null check (length(kind) <= 40),
  title       text not null check (length(title) between 1 and 160),
  body        text check (length(body) <= 600),
  link        text check (link ~ '^/'),
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index notification_profile_idx on public.notification(profile_id, created_at desc);

alter table public.notification enable row level security;
create policy own_notification on public.notification for select to authenticated using (profile_id = app.me());
create policy mark_read on public.notification for update to authenticated
  using (profile_id = app.me()) with check (profile_id = app.me());

-- Server-side helper: notify everyone with a role (e.g. all ops). Not callable from the API.
create function app.notify_role(p_roles public.app_role[], p_kind text, p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notification (profile_id, kind, title, body, link)
  select id, p_kind, p_title, p_body, p_link from public.profile where role = any(p_roles) and active
$$;
revoke all on function app.notify_role(public.app_role[], text, text, text, text) from public, authenticated;

-- ---------------------------------------------------------------- support requests
create table public.support_request (
  id                 uuid primary key default gen_random_uuid(),
  student_id         uuid not null references public.profile(id) on delete cascade,
  topic              text not null check (topic in ('course','placement','other','concern')),
  mode               text not null default 'written' check (mode in ('written','call')),
  subject            text not null check (length(subject) between 3 and 140),
  status             text not null default 'sent' check (status in ('sent','seen','replied','closed')),
  assigned_to        uuid references public.profile(id) on delete set null,
  -- A concern about a teacher: that teacher must never see or handle it (FR-SUP-4).
  about_teacher_id   uuid references public.profile(id) on delete set null,
  flagged            boolean not null default false,
  first_response_at  timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (assigned_to is null or assigned_to is distinct from about_teacher_id)
);
create index support_request_status_idx on public.support_request(status, created_at);
create index support_request_student_idx on public.support_request(student_id);

create table public.support_message (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references public.support_request(id) on delete cascade,
  author_id   uuid not null references public.profile(id) on delete cascade,
  body        text not null check (length(body) between 1 and 4000),
  created_at  timestamptz not null default now()
);
create index support_message_request_idx on public.support_message(request_id, created_at);

create function app.can_handle_request(r uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.support_request s
    where s.id = r and (
      app.my_role() in ('ops','super_admin')
      or (s.assigned_to = app.me() and s.about_teacher_id is distinct from app.me())
    ))
$$;
create function app.can_see_request(r uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can_handle_request(r)
      or exists (select 1 from public.support_request s where s.id = r and s.student_id = app.me())
$$;
revoke all on all functions in schema app from public;
grant execute on function app.can_handle_request(uuid), app.can_see_request(uuid) to authenticated;

alter table public.support_request enable row level security;
alter table public.support_message enable row level security;

create policy read_request on public.support_request for select to authenticated using (app.can_see_request(id));
create policy open_request on public.support_request for insert to authenticated with check (
  student_id = app.me() and app.my_role() = 'student'
  and status = 'sent' and assigned_to is null and first_response_at is null
);
-- Status and assignment change only through the functions below.

create policy read_message on public.support_message for select to authenticated using (app.can_see_request(request_id));
create policy write_message on public.support_message for insert to authenticated with check (
  author_id = app.me() and app.can_see_request(request_id)
  and exists (select 1 from public.support_request s where s.id = request_id and s.status <> 'closed')
);

-- A new message moves the request on: staff reply → 'replied'; student follow-up → 'sent'.
create function app.on_support_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.support_request; staff boolean;
begin
  select * into s from public.support_request where id = new.request_id;
  staff := new.author_id <> s.student_id;
  update public.support_request set
    status = case when staff then 'replied' else 'sent' end,
    first_response_at = case when staff then coalesce(first_response_at, now()) else first_response_at end,
    updated_at = now()
  where id = s.id;
  if staff then
    insert into public.notification (profile_id, kind, title, body, link)
    values (s.student_id, 'support_reply', 'Reply from TQC: ' || s.subject, left(new.body, 200), '/student/talk/' || s.id);
  elsif s.assigned_to is not null then
    insert into public.notification (profile_id, kind, title, link)
    values (s.assigned_to, 'support_followup', 'Student follow-up: ' || s.subject, '/talk/' || s.id);
  end if;
  return new;
end $$;
create trigger support_message_after after insert on public.support_message
  for each row execute function app.on_support_message();

-- New request: tell ops. Only the topic goes in the notification, never the text.
create function app.on_support_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify_role(array['ops','super_admin']::public.app_role[],
    case when new.flagged then 'support_urgent' else 'support_new' end,
    case when new.flagged then 'Urgent: a student may need help now' else 'New Talk to Us request' end,
    'Topic: ' || new.topic || case when new.mode = 'call' then ' · asks for a call' else '' end,
    '/talk/' || new.id);
  return new;
end $$;
create trigger support_request_after after insert on public.support_request
  for each row execute function app.on_support_request();

create function public.support_update(p_request uuid, p_status text, p_assign uuid default null, p_unassign boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.support_request; ops boolean := app.my_role() in ('ops','super_admin');
begin
  select * into s from public.support_request where id = p_request for update;
  if not found or not app.can_handle_request(p_request) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_status is not null and p_status not in ('seen','replied','closed','sent') then
    raise exception 'bad status' using errcode = '22023';
  end if;
  if (p_assign is not null or p_unassign) and not ops then
    raise exception 'only ops can assign' using errcode = '42501';
  end if;
  if p_assign is not null and (p_assign = s.about_teacher_id or not exists (
       select 1 from public.profile where id = p_assign and active and role in ('teacher','placement','ops','super_admin'))) then
    raise exception 'cannot assign to this person' using errcode = '22023';
  end if;
  update public.support_request set
    status = coalesce(p_status, status),
    assigned_to = case when p_unassign then null else coalesce(p_assign, assigned_to) end,
    updated_at = now()
  where id = p_request;
  insert into public.audit_event(actor_id, action, entity, entity_id, after)
  values (app.me(), 'support_update', 'support_request', p_request::text,
          jsonb_build_object('status', p_status, 'assigned_to', p_assign, 'unassign', p_unassign));
  if p_assign is not null then
    insert into public.notification (profile_id, kind, title, link)
    values (p_assign, 'support_assigned', 'Assigned to you: ' || s.subject, '/talk/' || s.id);
  end if;
end $$;
revoke all on function public.support_update(uuid, text, uuid, boolean) from public, anon;
grant execute on function public.support_update(uuid, text, uuid, boolean) to authenticated;

-- Counts by topic and status for dashboards (FR-SUP-9). No names, no text.
create function public.support_counts(p_since date)
returns table (topic text, status text, n bigint, overdue bigint)
language sql stable security definer set search_path = '' as $$
  select topic, status, count(*),
         count(*) filter (where first_response_at is null and status in ('sent','seen')
                          and created_at < now() - make_interval(days => coalesce(
                            (select (value #>> '{}')::int from public.app_setting where key = 'support.response_days'), 2)))
  from public.support_request
  where created_at >= p_since and app.my_role() in ('ops','super_admin')
  group by topic, status
$$;
revoke all on function public.support_counts(date) from public, anon;
grant execute on function public.support_counts(date) to authenticated;

-- ---------------------------------------------------------------- feedback forms
create table public.feedback_form (
  id           uuid primary key default gen_random_uuid(),
  batch_id     uuid not null references public.batch(id) on delete cascade,
  title        text not null check (length(title) between 3 and 140),
  -- [{"id":"q1","kind":"rating"|"text","label":"..."}]
  questions    jsonb not null check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 1 and 12),
  -- The teacher this form is about, if any. Kept so their view stays anonymous.
  about_teacher_id uuid references public.profile(id) on delete set null,
  closes_on    date,
  created_by   uuid references public.profile(id),
  created_at   timestamptz not null default now()
);
create table public.feedback_response (
  id          uuid primary key default gen_random_uuid(),
  form_id     uuid not null references public.feedback_form(id) on delete cascade,
  student_id  uuid not null references public.profile(id) on delete cascade,
  answers     jsonb not null check (jsonb_typeof(answers) = 'object'),
  created_at  timestamptz not null default now(),
  unique (form_id, student_id)
);

alter table public.feedback_form enable row level security;
alter table public.feedback_response enable row level security;

create policy read_form on public.feedback_form for select to authenticated using (app.can_see_batch(batch_id));
create policy write_form on public.feedback_form for all to authenticated
  using (app.can_edit_batch(batch_id)) with check (app.can_edit_batch(batch_id));

-- Students see and write only their own answers; ops sees everything;
-- teachers have no row access at all: they use feedback_summary().
create policy read_response on public.feedback_response for select to authenticated
  using (student_id = app.me() or app.my_role() in ('ops','super_admin'));
create policy give_response on public.feedback_response for insert to authenticated with check (
  student_id = app.me() and app.my_role() = 'student'
  and exists (select 1 from public.feedback_form f where f.id = form_id
              and f.batch_id = app.my_batch() and (f.closes_on is null or f.closes_on >= current_date))
);

-- Anonymous summary for teachers and ops: averages for ratings, and comments
-- only once at least 3 students have answered, so no one can be singled out.
create function public.feedback_summary(p_form uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare f public.feedback_form; n int; q jsonb; result jsonb := '[]'::jsonb;
begin
  select * into f from public.feedback_form where id = p_form;
  if not found or not app.can_edit_batch(f.batch_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  select count(*) into n from public.feedback_response where form_id = p_form;
  for q in select * from jsonb_array_elements(f.questions) loop
    if q->>'kind' = 'rating' then
      result := result || jsonb_build_object('id', q->>'id', 'label', q->>'label', 'kind', 'rating',
        'average', (select round(avg((answers->>(q->>'id'))::numeric), 2) from public.feedback_response
                    where form_id = p_form and answers ? (q->>'id')),
        'count', (select count(*) from public.feedback_response where form_id = p_form and answers ? (q->>'id')));
    else
      result := result || jsonb_build_object('id', q->>'id', 'label', q->>'label', 'kind', 'text',
        'comments', case when n >= 3 then coalesce((select jsonb_agg(answers->>(q->>'id') order by random())
                    from public.feedback_response where form_id = p_form
                    and coalesce(answers->>(q->>'id'), '') <> ''), '[]'::jsonb) else '[]'::jsonb end);
    end if;
  end loop;
  return jsonb_build_object('responses', n, 'questions', result, 'comments_hidden', n < 3);
end $$;
revoke all on function public.feedback_summary(uuid) from public, anon;
grant execute on function public.feedback_summary(uuid) to authenticated;

revoke all on all tables in schema public from anon;

insert into public.app_setting (key, value) values ('support.response_days', '2')
on conflict (key) do nothing;
