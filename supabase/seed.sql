-- Sample data for the prototype. Every person here is made up and uses an
-- example.org address, so nothing real is ever in this public repository.
-- Real people (staff, Panaah's students) are added in the app or by a one-off
-- step outside the repo, never in this file.
--
-- Safe to run only on an empty database: it stops if any programme exists.

do $$
begin
  if exists (select 1 from public.programme) then
    raise exception 'seed.sql: the database already has data; not seeding over it';
  end if;
end $$;

insert into public.partner_org (name, kind) values
  ('The Quest Center', 'tqc'),
  ('Panaah', 'nonprofit'),
  ('Sample Arts and Science College', 'college');

-- The two sample courses (PRD D40). Modules follow TQC's curricula.
insert into public.programme (code, title, hours, modules) values
('TQDA-01', 'Introduction to Data Analytics', 80, '[
  {"title":"Introduction to Statistics","hours":4,"topics":["Meaning of statistics, data and its types","Organising data: tables, rank order, frequency distribution","Presenting data: types of graphs"]},
  {"title":"Descriptive Statistics","hours":6,"topics":["Mean, median, mode","Normal curve and skewness","Standard deviation"]},
  {"title":"Understanding Data","hours":6,"topics":["Getting familiar with data","Asking the right questions","Looking for insights","Questioning the data and results","Visualising data"]},
  {"title":"Visualising Data using Tableau","hours":24,"topics":["Why Tableau","Tableau vs Excel and Google Sheets","Setting up Tableau Public","Dimensions and measures","Joins and relationships","Chart types"]},
  {"title":"Assignments","hours":40,"topics":["Graph types","Mean, median, mode","Basic visualisations","Tableau electronics retailer charts","Tableau complex visualisations"]}
]'::jsonb),
('TQDA-03', 'Data Analytics with Python', 60, '[
  {"title":"Introduction to Python","hours":12,"topics":["What is Python","Google Colab","Data types","Lists, tuples, dictionaries, sets","Operators","Conditional statements","Loops"]},
  {"title":"Data Analytics with Python","hours":4,"topics":["Real-world uses","Python vs Excel","Careers in data analytics"]},
  {"title":"Pandas","hours":10,"topics":["Key libraries","Pandas deep dive","Data cleaning","Transposing data"]},
  {"title":"NumPy","hours":8,"topics":["NumPy deep dive"]},
  {"title":"Matplotlib","hours":10,"topics":["Plots with Matplotlib"]},
  {"title":"Final project","hours":16,"topics":["Steps in data analytics","End-to-end exercise","Final project and hackathon"]}
]'::jsonb);

insert into public.batch (partner_id, programme_id, name, starts_on, ends_on, plan_cadence)
select p.id, g.id, v.name, v.starts_on::date, v.ends_on::date, v.cadence
from (values
  ('Panaah',                          'TQDA-01', 'Panaah Data Analytics 2026-27',  '2026-12-01', '2027-02-28', 'weekly'),
  ('Sample Arts and Science College', 'TQDA-01', 'College Data Analytics 2026-28', '2026-07-01', '2028-06-30', 'monthly'),
  ('The Quest Center',                'TQDA-03', 'TQC Python Cohort 1',            '2027-01-05', '2027-03-31', 'weekly')
) as v(partner, code, name, starts_on, ends_on, cadence)
join public.partner_org p on p.name = v.partner
join public.programme g on g.code = v.code;

-- Staff and partner users (demo accounts).
insert into public.profile (email, full_name, role, partner_id)
select v.email, v.full_name, v.role::public.app_role, p.id
from (values
  ('ops.demo@example.org',        'Ops Demo',        'ops',       'The Quest Center'),
  ('placement.demo@example.org',  'Placement Demo',  'placement', 'The Quest Center'),
  ('teacher.one@example.org',     'Asha Teacher',    'teacher',   'The Quest Center'),
  ('teacher.two@example.org',     'Ravi Teacher',    'teacher',   'The Quest Center'),
  ('teacher.three@example.org',   'Meena Teacher',   'teacher',   'The Quest Center'),
  ('partner.panaah@example.org',  'Panaah Coordinator Demo',  'partner', 'Panaah'),
  ('partner.college@example.org', 'College Coordinator Demo', 'partner', 'Sample Arts and Science College')
) as v(email, full_name, role, partner)
join public.partner_org p on p.name = v.partner;

insert into public.batch_teacher (batch_id, teacher_id)
select b.id, t.id from (values
  ('Panaah Data Analytics 2026-27',  'teacher.one@example.org'),
  ('College Data Analytics 2026-28', 'teacher.two@example.org'),
  ('TQC Python Cohort 1',            'teacher.three@example.org'),
  ('TQC Python Cohort 1',            'teacher.one@example.org')
) as v(batch, email)
join public.batch b on b.name = v.batch
join public.profile t on t.email = v.email;

-- TQC teachers serving partners' batches are linked to those partners (0010).
insert into public.partner_teacher (partner_id, teacher_id)
select distinct b.partner_id, bt.teacher_id from public.batch_teacher bt join public.batch b on b.id = bt.batch_id
 join public.partner_org p on p.id = b.partner_id where p.kind <> 'tqc'
on conflict do nothing;
update public.batch_teacher bt set is_lead = true
 where (bt.batch_id, bt.teacher_id) in (select distinct on (batch_id) batch_id, teacher_id from public.batch_teacher order by batch_id, teacher_id);

-- 60 made-up students, 20 per batch, with varied backgrounds for the AI plan.
with names as (
  select n,
    (array['Aarti','Bhavesh','Chetna','Deepak','Esha','Farhan','Gauri','Harish','Isha','Jatin',
           'Kavya','Lokesh','Manisha','Nikhil','Ojas','Pooja','Rahul','Sneha','Tanvi','Vikas'])[1 + (n - 1) % 20] as first,
    (array['Patil','Shaikh','Jadhav','Kulkarni','Pawar','Deshmukh','More','Gaikwad','Shinde','Kamble'])[1 + (n - 1) % 10] as last
  from generate_series(1, 60) as n
), batches as (
  select id, row_number() over (order by name) as k from public.batch
), students as (
  insert into public.profile (email, full_name, role, partner_id)
  select format('student%s@example.org', lpad(n::text, 2, '0')), first || ' ' || last, 'student', b.partner_id
  from names
  join batches bk on bk.k = 1 + (n - 1) / 20
  join public.batch b on b.id = bk.id
  returning id, email
)
insert into public.enrolment (student_id, batch_id, background, placement_ready)
select s.id, b.id,
  jsonb_build_object(
    'degree', (array['BCom','BSc','BA','BCA','BBA'])[1 + (n % 5)],
    'year', (array['2nd year','3rd year','Final year','Graduate'])[1 + (n % 4)],
    'assessment_score', 35 + (n * 7) % 60,
    'english_level', (array['A2','B1','B1','B2','C1'])[1 + (n % 5)]
  ),
  (n % 6 = 0)
from students s
join lateral (select substring(s.email from 'student(\d+)')::int as n) x on true
join batches bk on bk.k = 1 + (x.n - 1) / 20
join public.batch b on b.id = bk.id;

insert into public.app_setting (key, value) values
  ('interview.technical_url', '"https://example.org/ng-technical-interview-placeholder"'),
  ('interview.max_attempts', '2')
on conflict (key) do nothing;

-- Claude prices (USD per million tokens), from Anthropic's price list.
insert into public.ai_price (provider, model, input_per_mtok, output_per_mtok, cache_read_per_mtok, currency, effective_from) values
  ('anthropic', 'claude-haiku-5-5',  0.10,  0.50, 0.01, 'USD', '2026-12-01'),
  ('anthropic', 'claude-sonnet-5-5', 2.00, 10.00, 0.10, 'USD', '2026-12-01'),
  ('anthropic', 'claude-opus-5-5',   4.00, 20.00, 0.20, 'USD', '2026-12-01');

-- Sample data marker (0037): every seeded partner except TQC and Panaah, and every seeded batch, is sample.
update public.partner_org set is_sample = true where kind <> 'tqc' and name <> 'Panaah';
update public.batch set is_sample = true;
