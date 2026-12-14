-- Demo people for trying each journey (prototype only). Made-up names at the
-- demo.thequestconnect.example domain. Safe to run more than once.
-- Sign-ins (passwords) are created separately from a local, git-ignored file.
-- Turn them off before real students join: scripts/demo-accounts-off.sql.

with tqc as (select id from public.partner_org where kind = 'tqc' limit 1),
     panaah as (select id from public.partner_org where name = 'Panaah' limit 1),
     college as (select id from public.partner_org where kind = 'college' order by name limit 1)
insert into public.profile (email, full_name, role, partner_id, partner_level)
select v.email, v.name, v.role::public.app_role, v.partner, v.level
from (values
  ('founder@demo.thequestconnect.example',         'Demo Founder',          'super_admin', (select id from tqc),     null),
  ('ops@demo.thequestconnect.example',             'Demo Ops (Nidhi)',      'ops',         (select id from tqc),     null),
  ('teacher.tqc@demo.thequestconnect.example',     'Demo Teacher (TQC)',    'teacher',     (select id from tqc),     null),
  ('teacher.panaah@demo.thequestconnect.example',  'Demo Teacher (Panaah)', 'teacher',     (select id from panaah),  null),
  ('partner.panaah@demo.thequestconnect.example',  'Demo Panaah Admin',     'partner',     (select id from panaah),  'admin'),
  ('partner.viewer@demo.thequestconnect.example',  'Demo Panaah Viewer',    'partner',     (select id from panaah),  'viewer'),
  ('partner.college@demo.thequestconnect.example', 'Demo College Admin',    'partner',     (select id from college), 'admin'),
  ('placement@demo.thequestconnect.example',       'Demo Placement',        'placement',   (select id from tqc),     null),
  ('student@demo.thequestconnect.example',         'Demo Student',          'student',     (select id from panaah),  null),
  ('alumni@demo.thequestconnect.example',          'Demo Alumni',           'student',     (select id from panaah),  null)
) as v(email, name, role, partner, level)
on conflict do nothing;

-- Teachers on the Panaah batch: the TQC teacher is linked to Panaah first.
insert into public.partner_teacher (partner_id, teacher_id)
select (select id from public.partner_org where name = 'Panaah'), id from public.profile where email = 'teacher.tqc@demo.thequestconnect.example'
on conflict do nothing;
insert into public.batch_teacher (batch_id, teacher_id, is_lead)
select b.id, p.id, false from public.batch b, public.profile p
 where b.name = 'Panaah Data Analytics 2026-27' and p.email in ('teacher.tqc@demo.thequestconnect.example', 'teacher.panaah@demo.thequestconnect.example')
on conflict do nothing;
insert into public.staff_detail (profile_id, phone, qualification, notes)
select id, '+919000000091', 'M.Sc. Statistics', 'Demo teacher' from public.profile where email = 'teacher.panaah@demo.thequestconnect.example'
on conflict do nothing;

-- The student (active) and the alumni (completed) in the Panaah batch.
insert into public.enrolment (student_id, batch_id, status, background)
select p.id, b.id, 'active', '{"degree":"B.Com","year":"Final year","english_level":"B1"}'::jsonb
  from public.profile p, public.batch b
 where p.email = 'student@demo.thequestconnect.example' and b.name = 'Panaah Data Analytics 2026-27'
   and not exists (select 1 from public.enrolment e where e.student_id = p.id);
insert into public.enrolment (student_id, batch_id, status, background, ended_on, ended_reason)
select p.id, b.id, 'completed', '{"degree":"BBA","year":"Graduated","english_level":"B2"}'::jsonb, current_date - 3, 'Finished all modules'
  from public.profile p, public.batch b
 where p.email = 'alumni@demo.thequestconnect.example' and b.name = 'Panaah Data Analytics 2026-27'
   and not exists (select 1 from public.enrolment e where e.student_id = p.id);
insert into public.student_detail (profile_id, phone, city, state)
select id, '+919000000092', 'Pune', 'Maharashtra' from public.profile where email = 'student@demo.thequestconnect.example'
on conflict do nothing;

-- The demo student's attendance: present at every class so far, absent at one.
insert into public.attendance_mark (session_id, student_id, status, marked_by)
select s.id, p.id, case when row_number() over (order by s.held_on) = 2 then 'absent' else 'present' end, s.created_by
  from public.attendance_session s join public.batch b on b.id = s.batch_id, public.profile p
 where b.name = 'Panaah Data Analytics 2026-27' and p.email = 'student@demo.thequestconnect.example'
on conflict do nothing;

-- One scored English practice interview each, and job interviews for the alumni.
insert into public.interview_session (student_id, kind, topic_id, topic_title, attempt_no, state, started_at, ended_at, percent, band, report)
select p.id, 'english', 'TQC_DA_ROLE', 'Tell me about yourself', 1, 'scored', now() - interval '6 days', now() - interval '6 days' + interval '14 minutes',
       x.pct, x.band, jsonb_build_object('summary', 'Demo report: clear answers, add one example to each.', 'next_goal', 'Give one example in every answer.')
  from public.profile p join (values ('student@demo.thequestconnect.example', 58, 'Intermediate (B1)'), ('alumni@demo.thequestconnect.example', 71, 'Upper intermediate (B2)')) x(email, pct, band) on x.email = p.email
 where not exists (select 1 from public.interview_session s where s.student_id = p.id);
insert into public.placement_interview (student_id, company, role_title, held_on, stage, monthly_salary_inr, joining_on, entered_by, confirmed_by, confirmed_at)
select p.id, x.company, x.role, current_date - x.ago, x.stage, x.salary, x.joining, p.id,
       case when x.stage = 'placed' then (select id from public.profile where email = 'placement@demo.thequestconnect.example') end,
       case when x.stage = 'placed' then now() end
  from public.profile p, (values ('Demo Analytics Pvt Ltd', 'Junior data analyst', 20, 'not_selected', null::int, null::date),
                                 ('Sample Retail Co', 'MIS executive', 8, 'placed', 18000, current_date + 10)) x(company, role, ago, stage, salary, joining)
 where p.email = 'alumni@demo.thequestconnect.example'
   and not exists (select 1 from public.placement_interview i where i.student_id = p.id);
