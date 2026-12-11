-- Sample data so every journey has something to show: partner contacts, class
-- times, batch content (Classroom and Drive links) and announcements.
-- Made-up people and numbers only. Safe to run again: it adds only what's missing.

-- Partner contacts (one primary each).
insert into public.partner_contact (partner_id, name, role_title, phone, email, is_primary, city, state)
select p.id, c.name, c.role, c.phone, c.email, c.is_primary, c.city, c.state
from public.partner_org p
join (values
  ('Panaah', 'Sample Programme Lead', 'Programme lead', '+919000000081', 'programme.lead@example.org', true, 'Pune', 'Maharashtra'),
  ('Panaah', 'Sample Centre Coordinator', 'Centre coordinator', '+919000000082', 'centre@example.org', false, 'Pune', 'Maharashtra'),
  ('Sample Arts and Science College', 'Sample Placement Officer', 'Training and placement officer', '+919000000083', 'tpo@example.org', true, 'Nashik', 'Maharashtra')
) as c(partner, name, role, phone, email, is_primary, city, state) on c.partner = p.name
where not exists (select 1 from public.partner_contact x where x.partner_id = p.id and x.name = c.name and x.active);

-- Class times.
insert into public.batch_class_slot (batch_id, weekday, start_time, end_time)
select b.id, s.weekday, s.start_time::time, s.end_time::time
from public.batch b
join (values
  ('Panaah Data Analytics 2026-27', 1, '10:00', '12:00'),
  ('Panaah Data Analytics 2026-27', 3, '10:00', '12:00'),
  ('Panaah Data Analytics 2026-27', 5, '10:00', '12:00'),
  ('College Data Analytics 2026-28', 2, '14:00', '16:00'),
  ('College Data Analytics 2026-28', 4, '14:00', '16:00'),
  ('TQC Python Cohort 1', 6, '11:00', '13:00')
) as s(batch, weekday, start_time, end_time) on s.batch = b.name
where not exists (select 1 from public.batch_class_slot x where x.batch_id = b.id and x.weekday = s.weekday);

-- Batch content: the Classroom class and the course folders in TQC's Drive.
insert into public.batch_resource (batch_id, kind, title, url, sort)
select b.id, r.kind, r.title, r.url, r.sort
from public.batch b
join (values
  ('Panaah Data Analytics 2026-27', 'classroom', 'Google Classroom: Panaah Data Analytics', 'https://classroom.google.com/c/ODkwNTcwNDgyMTU1', 1),
  ('Panaah Data Analytics 2026-27', 'drive', 'Course folder: Basic Data Analytics (slides, assignments, datasets)', 'https://drive.google.com/drive/folders/1L4x6jqm0_299yv1y3ty60BHpQ1ZkYW6L', 2),
  ('College Data Analytics 2026-28', 'drive', 'Course folder: Basic Data Analytics (slides, assignments, datasets)', 'https://drive.google.com/drive/folders/1L4x6jqm0_299yv1y3ty60BHpQ1ZkYW6L', 2),
  ('TQC Python Cohort 1', 'drive', 'Course folder: Data Analytics with Python (slides, notebooks, assignments)', 'https://drive.google.com/drive/folders/1jdeWXjj32C5A3n7TNsQBuLWK8qiDtZ1D', 2)
) as r(batch, kind, title, url, sort) on r.batch = b.name
where not exists (select 1 from public.batch_resource x where x.batch_id = b.id and x.url = r.url and x.active);

-- One announcement per batch, from its lead teacher.
insert into public.announcement (batch_id, title, body, posted_by)
select b.id, a.title, a.body,
  (select bt.teacher_id from public.batch_teacher bt where bt.batch_id = b.id order by bt.is_lead desc limit 1)
from public.batch b
join (values
  ('Panaah Data Analytics 2026-27', 'Assignment 2 due on Saturday', 'Please hand in Assignment 2 (descriptive statistics) on Classroom by Saturday. Bring your questions to Friday''s class.'),
  ('College Data Analytics 2026-28', 'No class on exam days', 'Classes pause during your college exams. Your plan moves automatically, so nothing is lost.'),
  ('TQC Python Cohort 1', 'Welcome to the Python cohort', 'Install nothing yet: we will use Google Colab in the browser. Bring a charged phone or laptop.')
) as a(batch, title, body) on a.batch = b.name
where not exists (select 1 from public.announcement x where x.batch_id = b.id and x.title = a.title);
