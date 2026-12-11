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
