-- 0014: feedback forms get multiple-choice questions and a template library
-- (FR-FB-2); students are alerted when a form opens and when they fall behind
-- their plan (FR-NOT-2); a call request carries a preferred time (FR-SUP-2).

-- ---------------------------------------------------------------- question checks
-- A question is {"id","kind","label"} with kind rating | text | choice.
-- A choice question also has "options": 2 to 6 distinct short labels.
create function app.valid_questions(q jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(q) = 'array'
     and jsonb_array_length(q) between 1 and 12
     and not exists (
       select 1 from jsonb_array_elements(q) x
        where jsonb_typeof(x) <> 'object'
           or coalesce(x->>'kind', '') not in ('rating','text','choice')
           or length(coalesce(x->>'label', '')) not between 3 and 200
           or (x->>'kind' = 'choice' and (
                jsonb_typeof(x->'options') is distinct from 'array'
                or jsonb_array_length(x->'options') not between 2 and 6
                or exists (select 1 from jsonb_array_elements(x->'options') o
                            where jsonb_typeof(o) <> 'string' or length(o #>> '{}') not between 1 and 80)
                or (select count(distinct lower(o #>> '{}')) from jsonb_array_elements(x->'options') o)
                   <> jsonb_array_length(x->'options'))))
$$;

alter table public.feedback_form add constraint feedback_form_questions_valid
  check (app.valid_questions(questions)) not valid;

-- ---------------------------------------------------------------- templates
create table public.feedback_template (
  id          uuid primary key default gen_random_uuid(),
  title       text not null unique check (length(title) between 3 and 80),
  description text check (length(description) <= 300),
  questions   jsonb not null check (app.valid_questions(questions)),
  sort        int not null default 100,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
alter table public.feedback_template enable row level security;
-- Every staff member can read them; only ops and founders change the library.
create policy read_template on public.feedback_template for select to authenticated
  using (app.my_role() <> 'student');
create policy write_template on public.feedback_template for all to authenticated
  using (app.my_role() in ('ops','super_admin')) with check (app.my_role() in ('ops','super_admin'));

insert into public.feedback_template (title, description, sort, questions) values
('Course check-in', 'A quick pulse on how classes are going. Good every 2 to 4 weeks.', 10, '[
  {"id":"q1","kind":"rating","label":"How clear were the classes these past weeks?"},
  {"id":"q2","kind":"choice","label":"How is the pace?","options":["Too slow","Just right","Too fast"]},
  {"id":"q3","kind":"rating","label":"How confident do you feel about what we covered?"},
  {"id":"q4","kind":"choice","label":"What would help you most right now?","options":["More practice exercises","Revision of past topics","More examples","Help with assignments"]},
  {"id":"q5","kind":"text","label":"What should we change or keep doing?"}]'::jsonb),
('Teacher feedback', 'How the teacher explains, supports and keeps the class going.', 20, '[
  {"id":"q1","kind":"rating","label":"How well does your teacher explain new topics?"},
  {"id":"q2","kind":"rating","label":"How helpful is your teacher when you are stuck?"},
  {"id":"q3","kind":"choice","label":"Do classes start and end on time?","options":["Always","Mostly","Sometimes","Rarely"]},
  {"id":"q4","kind":"choice","label":"Do you feel comfortable asking questions in class?","options":["Yes","Somewhat","No"]},
  {"id":"q5","kind":"text","label":"One thing your teacher does well, and one thing they could do better"}]'::jsonb),
('Module feedback', 'At the end of a module: was it useful, and is the class ready to move on?', 30, '[
  {"id":"q1","kind":"rating","label":"How useful was this module for your career?"},
  {"id":"q2","kind":"choice","label":"How difficult was this module?","options":["Easy","About right","Hard","Very hard"]},
  {"id":"q3","kind":"rating","label":"How good were the slides, videos and notebooks?"},
  {"id":"q4","kind":"choice","label":"Are you ready for the next module?","options":["Yes","I need a little revision","I need a lot of help"]},
  {"id":"q5","kind":"text","label":"Which topic in this module was hardest, and why?"}]'::jsonb)
on conflict (title) do nothing;

-- ---------------------------------------------------------------- summary with choices
-- Same anonymity as before: averages and counts for everyone who can edit the
-- batch, written comments only once at least 3 students have answered.
create or replace function public.feedback_summary(p_form uuid)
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
    elsif q->>'kind' = 'choice' then
      result := result || jsonb_build_object('id', q->>'id', 'label', q->>'label', 'kind', 'choice',
        'count', (select count(*) from public.feedback_response where form_id = p_form and answers ? (q->>'id')),
        'options', (select coalesce(jsonb_agg(jsonb_build_object('label', o.v,
                      'count', (select count(*) from public.feedback_response r
                                 where r.form_id = p_form and r.answers->>(q->>'id') = o.v)) order by o.i), '[]'::jsonb)
                    from jsonb_array_elements_text(q->'options') with ordinality o(v, i)));
    else
      result := result || jsonb_build_object('id', q->>'id', 'label', q->>'label', 'kind', 'text',
        'comments', case when n >= 3 then coalesce((select jsonb_agg(answers->>(q->>'id') order by random())
                    from public.feedback_response where form_id = p_form
                    and coalesce(answers->>(q->>'id'), '') <> ''), '[]'::jsonb) else '[]'::jsonb end);
    end if;
  end loop;
  return jsonb_build_object('responses', n, 'questions', result, 'comments_hidden', n < 3);
end $$;

-- A choice answer must be one of the question's options.
create function app.on_feedback_response() returns trigger
language plpgsql security definer set search_path = '' as $$
declare q jsonb;
begin
  for q in select x from public.feedback_form f, jsonb_array_elements(f.questions) x
            where f.id = new.form_id and x->>'kind' = 'choice' loop
    if new.answers ? (q->>'id') and not (q->'options' ? (new.answers->>(q->>'id'))) then
      raise exception 'not one of the options' using errcode = '22023';
    end if;
  end loop;
  return new;
end $$;
create trigger feedback_response_valid before insert or update on public.feedback_response
  for each row execute function app.on_feedback_response();

-- ---------------------------------------------------------------- alert: form opened
-- The automatic end-of-course form is created when a student completes; it isn't
-- announced to the whole batch.
create function app.on_feedback_form() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.title <> 'End of course feedback' then
    perform app.notify_batch_students(new.batch_id, 'feedback_open', 'New feedback form: ' || new.title,
      'Takes a minute. Your teacher sees only combined answers, never your name.', '/student/talk');
  end if;
  return null;
end $$;
create trigger feedback_form_opened after insert on public.feedback_form
  for each row execute function app.on_feedback_form();

-- ---------------------------------------------------------------- preferred call time
alter table public.support_request add column preferred_time text
  check (preferred_time is null or length(preferred_time) between 2 and 120);

-- ---------------------------------------------------------------- alert: behind the plan
-- How many plan units should be finished by `today`, laid out like
-- src/lib/schedule.ts schedule(): 7 or 30 active days per unit, break days skipped.
-- Returns -1 before the plan starts.
create function app.plan_units_due(p_starts date, p_cadence text, p_count int, p_breaks daterange[], p_today date)
returns int language plpgsql immutable set search_path = '' as $$
declare per int := case p_cadence when 'monthly' then 30 else 7 end;
        t date := p_starts; i int; active int; e date; due int := 0; lim date := p_starts + 7300;
begin
  if p_count = 0 or p_today < p_starts then return -1; end if;
  for i in 1..p_count loop
    while t < lim and t <@ any (p_breaks) loop t := t + 1; end loop;
    if i = 1 and p_today < t then return -1; end if;
    active := 0; e := t;
    while active < per and t < lim loop
      if not (t <@ any (p_breaks)) then active := active + 1; e := t; end if;
      t := t + 1;
    end loop;
    exit when e >= p_today;
    due := due + 1;
  end loop;
  return due;
end $$;

-- Runs daily. A student behind by the threshold (plan.behind_threshold_weeks,
-- in weeks; for a monthly plan ceil(weeks/4) months) gets one alert a week, and
-- each batch's teachers get one summary a week.
create function app.send_plan_behind_alerts() returns int
language plpgsql security definer set search_path = '' as $$
declare v_weeks int := coalesce((select (value #>> '{}')::int from public.app_setting where key = 'plan.behind_threshold_weeks'), 2);
        v_today date := (now() at time zone 'Asia/Kolkata')::date; v_n int := 0; r record; v_rows int;
        v_due int; v_behind int; v_min int;
begin
  create temp table if not exists pg_temp.behind (batch_id uuid, student_id uuid, units int) on commit drop;
  truncate pg_temp.behind;
  for r in
    select e.student_id, b.id as batch_id, b.partner_id, p.id as plan_id, p.cadence, p.starts_on,
           (select count(*) from public.plan_unit u where u.plan_id = p.id)::int as units,
           (select count(*) from public.plan_progress pp join public.plan_unit u on u.id = pp.unit_id
             where u.plan_id = p.id and pp.student_id = e.student_id and pp.status = 'done')::int as done
      from public.enrolment e
      join public.batch b on b.id = e.batch_id and not b.archived
      join lateral (select lp.* from public.learning_plan lp
                     where lp.batch_id = b.id and lp.status = 'approved'
                       and (lp.student_id = e.student_id or lp.student_id is null)
                     order by lp.student_id nulls last, lp.approved_at desc nulls last limit 1) p on true
     where e.status = 'active'
  loop
      v_due := app.plan_units_due(r.starts_on, r.cadence, r.units,
        coalesce((select array_agg(daterange(pb.starts_on, pb.ends_on, '[]')) from public.plan_break pb
                   where pb.is_tqc or pb.partner_id = r.partner_id or pb.batch_id = r.batch_id or pb.student_id = r.student_id),
                 '{}'::daterange[]), v_today);
      v_behind := v_due - r.done;
      v_min := case r.cadence when 'monthly' then greatest(1, ceil(v_weeks / 4.0)::int) else greatest(1, v_weeks) end;
      if v_due >= 0 and v_behind > 0 and v_behind >= v_min then
        insert into pg_temp.behind values (r.batch_id, r.student_id, v_behind);
      end if;
  end loop;

  insert into public.notification (profile_id, kind, title, body, link)
  select bh.student_id, 'plan_behind',
         'You are ' || bh.units || case when bh.units = 1 then ' unit' else ' units' end || ' behind your plan',
         'Mark the units you have finished, or use Talk to Us if something is holding you back.', '/student/plan'
    from pg_temp.behind bh
   where not exists (select 1 from public.notification n where n.profile_id = bh.student_id and n.kind = 'plan_behind'
                      and n.created_at > now() - interval '6 days 12 hours');
  get diagnostics v_rows = row_count; v_n := v_n + v_rows;

  insert into public.notification (profile_id, kind, title, body, link)
  select bt.teacher_id, 'plan_behind_batch',
         left(count(*) || case when count(*) = 1 then ' student is' else ' students are' end || ' behind the plan in ' || max(b.name), 160),
         'Check who is behind on the learning plan page.', '/batch/' || b.id || '/plan'
    from pg_temp.behind bh
    join public.batch b on b.id = bh.batch_id
    join public.batch_teacher bt on bt.batch_id = bh.batch_id
   where not exists (select 1 from public.notification n where n.profile_id = bt.teacher_id and n.kind = 'plan_behind_batch'
                      and n.link = '/batch/' || b.id || '/plan' and n.created_at > now() - interval '6 days 12 hours')
   group by bt.teacher_id, b.id;
  get diagnostics v_rows = row_count; v_n := v_n + v_rows;
  return v_n;
end $$;

revoke all on function app.send_plan_behind_alerts(), app.on_feedback_form(), app.on_feedback_response() from public, anon, authenticated;

do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    -- 03:00 UTC is 08:30 in India.
    perform cron.schedule('mera-safar-plan-behind', '0 3 * * *', 'select app.send_plan_behind_alerts()');
  end if;
end $do$;
