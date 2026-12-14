-- Demo activity for the prototype: made-up students only (example.org).
-- Run on a database that has supabase/seed.sql loaded. Safe to re-run: each
-- insert skips rows that already exist (matched by the [demo] tag). It never deletes.

-- Talk to Us requests from three Panaah students.
with s as (
  select p.id, p.email, row_number() over (order by p.email) as n
  from public.profile p join public.enrolment e on e.student_id = p.id
  join public.batch b on b.id = e.batch_id
  where b.name = 'Panaah Data Analytics 2026-27' and p.role = 'student'
)
insert into public.support_request (student_id, topic, mode, subject, created_at)
select id, v.topic, v.mode, v.subject, now() - v.age
from s join (values
  (1, 'course',    'written', 'Missed two weeks for college exams, how do I catch up? [demo]', interval '3 days'),
  (2, 'placement', 'call',    'Can I apply for jobs before finishing Tableau? [demo]',          interval '1 day'),
  (3, 'other',     'written', 'Laptop is slow when Tableau opens big files [demo]',             interval '5 hours')
) as v(n, topic, mode, subject, age) on v.n = s.n
where not exists (select 1 from public.support_request where subject like '%[demo]');

insert into public.support_message (request_id, author_id, body, created_at)
select r.id, r.student_id, v.body, r.created_at
from public.support_request r join (values
  ('Missed two weeks for college exams, how do I catch up? [demo]', 'I had semester exams and missed weeks 3 and 4. I am worried I will not finish on time.'),
  ('Can I apply for jobs before finishing Tableau? [demo]', 'There is a data entry opening near my home. Should I apply now or wait?'),
  ('Laptop is slow when Tableau opens big files [demo]', 'My laptop hangs when I open the Global Electronics file. Is there a smaller version?')
) as v(subject, body) on v.subject = r.subject
where not exists (select 1 from public.support_message m where m.request_id = r.id);

-- A teacher reply on the first one (the trigger marks it replied and notifies the student).
insert into public.support_message (request_id, author_id, body)
select r.id, t.id, 'Don''t worry. Your plan now has your exam break added, so weeks 3 and 4 have moved. Let''s do a 20-minute catch-up on Thursday after class.'
from public.support_request r, public.profile t
where r.subject like 'Missed two weeks%[demo]' and t.email = 'teacher.one@example.org'
  and not exists (select 1 from public.support_message m where m.request_id = r.id and m.author_id = t.id);
update public.support_request set assigned_to = (select id from public.profile where email = 'teacher.one@example.org')
where subject like 'Missed two weeks%[demo]';

-- A feedback round on the Panaah batch with 8 answers.
insert into public.feedback_form (batch_id, title, questions, created_by)
select b.id, 'Week 4 check-in [demo]',
  '[{"id":"q1","kind":"rating","label":"How clear were this week''s classes?"},
    {"id":"q2","kind":"rating","label":"Is the pace right for you?"},
    {"id":"q3","kind":"rating","label":"How helpful is your teacher when you''re stuck?"},
    {"id":"q4","kind":"text","label":"What should we change or keep doing?"}]'::jsonb,
  (select id from public.profile where email = 'teacher.one@example.org')
from public.batch b where b.name = 'Panaah Data Analytics 2026-27'
  and not exists (select 1 from public.feedback_form where title = 'Week 4 check-in [demo]');

with s as (
  select p.id, row_number() over (order by p.email) as n
  from public.profile p join public.enrolment e on e.student_id = p.id
  join public.batch b on b.id = e.batch_id
  where b.name = 'Panaah Data Analytics 2026-27' and p.role = 'student'
)
insert into public.feedback_response (form_id, student_id, answers)
select f.id, s.id, jsonb_build_object('q1', 3 + (s.n % 3), 'q2', 2 + (s.n % 4), 'q3', 4 + (s.n % 2),
  'q4', (array['More practice datasets please', 'Tableau class was fast', 'Recorded videos help a lot', '', 'Keep the small quizzes', '', 'Need more time for assignments', ''])[1 + (s.n % 8)])
from s, public.feedback_form f
where f.title = 'Week 4 check-in [demo]' and s.n <= 8
on conflict (form_id, student_id) do nothing;

-- ---------------------------------------------------------------- attendance, assignments, placement (0007)
-- Registers for the last few weeks of the two running batches. Most students
-- attend; every seventh student attends rarely, so the low-attendance list has
-- people on it.
with b as (
  select id, name from public.batch where name in ('College Data Analytics 2026-28', 'Panaah Data Analytics 2026-27')
), days as (
  select b.id as batch_id, d::date as held_on
    from b, generate_series(greatest((select starts_on from public.batch where id = b.id), current_date - 34), current_date - 1, interval '1 day') d
   where extract(isodow from d) in (case when b.name like 'College%' then 1 else 2 end, case when b.name like 'College%' then 4 else 5 end)
)
insert into public.attendance_session (batch_id, held_on, topic)
select batch_id, held_on, 'Class on ' || to_char(held_on, 'DD Mon') from days
on conflict (batch_id, held_on) do nothing;

insert into public.attendance_mark (session_id, student_id, status)
select s.id, e.student_id,
  case
    when substring(p.email from 'student(\d+)')::int % 7 = 3 then (array['absent','absent','present','absent','late'])[1 + abs(hashtext(e.student_id::text || s.held_on)) % 5]
    else (array['present','present','present','present','present','present','late','absent','present','excused'])[1 + abs(hashtext(e.student_id::text || s.held_on)) % 10]
  end
from public.attendance_session s
join public.enrolment e on e.batch_id = s.batch_id and e.status = 'active'
join public.profile p on p.id = e.student_id and p.email like 'student%@example.org'
on conflict (session_id, student_id) do nothing;

-- Sample assignments shaped like the TQDA courses (titles only, no course text).
with items(batch_name, ext, title, kind, due_offset, pts) as (values
  ('Panaah Data Analytics 2026-27', 'S1', 'Assignment 1: Mean, median and mode', 'assignment', -6, 20),
  ('Panaah Data Analytics 2026-27', 'S2', 'Assignment 2: Descriptive statistics', 'assignment', 1, 20),
  ('Panaah Data Analytics 2026-27', 'S3', 'Assignment 3: Understanding a dataset', 'assignment', 9, 20),
  ('College Data Analytics 2026-28', 'S1', 'Assignment 1: Mean, median and mode', 'assignment', -40, 20),
  ('College Data Analytics 2026-28', 'S2', 'Assignment 2: Descriptive statistics', 'assignment', -25, 20),
  ('College Data Analytics 2026-28', 'S3', 'Assignment 3: Understanding a dataset', 'assignment', -10, 20),
  ('College Data Analytics 2026-28', 'S4', 'Tableau project: Superstore dashboard', 'project', 2, 50)
)
insert into public.coursework (batch_id, source, external_id, title, kind, due_at, max_points)
select b.id, 'sample', i.ext, i.title, i.kind, (current_date + i.due_offset)::timestamptz + interval '18 hours', i.pts
from items i join public.batch b on b.name = i.batch_name
on conflict (batch_id, source, external_id) do nothing;

insert into public.submission (coursework_id, student_id, state, grade, late)
select c.id, e.student_id,
  case
    when c.due_at > now() then (case when h % 3 = 0 then 'turned_in' else 'assigned' end)
    when h % 9 = 0 or substring(p.email from 'student(\d+)')::int % 7 = 3 then 'missing'
    else 'returned'
  end,
  case when c.due_at <= now() and not (h % 9 = 0 or substring(p.email from 'student(\d+)')::int % 7 = 3)
       then round(c.max_points * (0.45 + (h % 55) / 100.0)) end,
  c.due_at <= now() and h % 5 = 0
from public.coursework c
join public.enrolment e on e.batch_id = c.batch_id and e.status = 'active'
join public.profile p on p.id = e.student_id and p.email like 'student%@example.org'
cross join lateral (select abs(hashtext(e.student_id::text || c.external_id)) as h) x
where c.source = 'sample'
on conflict (coursework_id, student_id) do nothing;

-- A few real-company interviews logged for placement-ready college students.
insert into public.placement_interview (student_id, company, role_title, held_on, stage, notes)
select e.student_id, v.company, v.role_title, current_date - v.ago, v.stage, null
from (values (1, 'Example Analytics Pvt Ltd', 'Junior data analyst', 12, 'offer'),
             (2, 'Sample Retail Ltd', 'MIS executive', 6, 'next_round'),
             (3, 'Demo Fintech', 'Data associate', 3, 'interviewed'),
             (4, 'Example Analytics Pvt Ltd', 'Junior data analyst', 12, 'not_selected')) v(k, company, role_title, ago, stage)
join (select e.student_id, row_number() over (order by p.email) as k
        from public.enrolment e join public.batch b on b.id = e.batch_id and b.name = 'College Data Analytics 2026-28'
        join public.profile p on p.id = e.student_id
       where e.placement_ready) e on e.k = v.k
where not exists (select 1 from public.placement_interview pi where pi.student_id = e.student_id and pi.company = v.company);

-- ---- 0022 details links (made-up sample values; safe to rerun)
update public.partner_org set
  about = 'Sample partner for the TheQuestConnect demo. A non-profit that runs skills programmes for young women and first-generation learners.',
  website = 'https://example.org/panaah', maps_link = 'https://www.google.com/maps/search/?api=1&query=Kothrud%2C+Pune'
 where name = 'Panaah' and about is null;
update public.partner_org set
  about = 'Sample college for the TheQuestConnect demo. An arts and science college whose final-year students take the TQC data analytics course.',
  website = 'https://example.org/college', maps_link = 'https://www.google.com/maps/search/?api=1&query=Nashik'
 where name = 'Sample Arts and Science College' and about is null;
update public.partner_org set
  about = 'The Quest Center runs professional courses for students in smaller colleges and helps them get placed.',
  website = 'https://thequestcenter.org', maps_link = 'https://www.google.com/maps/search/?api=1&query=Pune'
 where kind = 'tqc' and about is null;
update public.batch set location = 'Training room, Panaah centre, Kothrud, Pune',
  location_maps_link = 'https://www.google.com/maps/search/?api=1&query=Kothrud%2C+Pune'
 where name = 'Panaah Data Analytics 2026-27' and location is null;
update public.batch set location = 'Computer lab 2, Sample Arts and Science College, Nashik',
  location_maps_link = 'https://www.google.com/maps/search/?api=1&query=Nashik'
 where name = 'College Data Analytics 2026-28' and location is null;
update public.batch set location = 'Online (Google Meet) and TQC office, Pune',
  location_maps_link = 'https://www.google.com/maps/search/?api=1&query=Pune'
 where name = 'TQC Python Cohort 1' and location is null;
update public.programme set about = 'A first course in working with data. You learn the basic ideas of statistics, how to describe and clean a set of data, and how to turn it into clear charts and dashboards in Tableau. Each module ends with a hands-on assignment.'
 where code = 'TQDA-01' and about is null;
update public.programme set about = 'Learn Python for data work, step by step. You start with the basics of Python, then use Pandas and NumPy to clean and analyse data and Matplotlib to draw charts. The course ends with a final project you can show employers.'
 where code = 'TQDA-03' and about is null;
