-- Access-rule tests (checklist S2/S3): each role reads only what PRD §4 allows,
-- and is refused writes it must not make. Runs after the migrations and seed.
-- Any failed expectation raises an error, so the runner exits non-zero.

insert into auth.users(email) values
 ('ops.demo@example.org'), ('placement.demo@example.org'), ('teacher.one@example.org'),
 ('teacher.two@example.org'), ('partner.panaah@example.org'), ('student01@example.org'),
 ('stranger@example.org');

create function pg_temp.login(e text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', (select id::text from auth.users where email = e), false);
  set role authenticated;
end $$;

create function pg_temp.expect(label text, got bigint, want bigint) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL %: got %, expected %', label, got, want;
  end if;
  raise notice 'ok  %', label;
end $$;

create function pg_temp.rows_changed(stmt text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute stmt;
  get diagnostics n = row_count;
  return n;
end $$;

create function pg_temp.expect_refused(label text, stmt text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'FAIL %: was allowed', label;
exception
  when insufficient_privilege then raise notice 'ok  % (refused)', label;
  when others then
    if sqlerrm like 'FAIL%' then raise; end if;
    raise notice 'ok  % (refused: %)', label, sqlerrm;
end $$;

-- What each role can read: profiles / enrolments / batches.
do $$
declare r record;
begin
  for r in select * from (values
    ('ops.demo@example.org',        67, 60, 3),
    ('placement.demo@example.org',  61, 60, 3),  -- every student, plus self
    ('teacher.one@example.org',     41, 40, 2),  -- two batches
    ('teacher.two@example.org',     21, 20, 1),
    ('partner.panaah@example.org',  22, 20, 1),  -- own organisation: students, self, linked TQC teacher
    ('student01@example.org',        2,  1, 1),  -- self and their teacher
    ('stranger@example.org',         0,  0, 0)   -- signed in, never invited
  ) as t(email, profiles, enrolments, batches) loop
    perform pg_temp.login(r.email);
    perform pg_temp.expect(r.email || ' profiles',   (select count(*) from public.profile),   r.profiles);
    perform pg_temp.expect(r.email || ' enrolments', (select count(*) from public.enrolment), r.enrolments);
    perform pg_temp.expect(r.email || ' batches',    (select count(*) from public.batch),     r.batches);
    reset role;
  end loop;
end $$;

-- Writes a teacher must not make.
select pg_temp.login('teacher.one@example.org');
select pg_temp.expect('teacher direct enrolment update',
  pg_temp.rows_changed('update public.enrolment set placement_ready = true'), 0);
select pg_temp.expect('teacher self-promotion',
  pg_temp.rows_changed($q$update public.profile set role = 'ops'$q$), 0);
select pg_temp.expect_refused('teacher marks placement ready outside their batches',
  'select public.set_placement_ready((select id from public.enrolment e where not app.teaches(e.batch_id) limit 1), true)');
select pg_temp.expect_refused('teacher changes a setting',
  $q$select public.update_setting('interview.max_attempts', '5')$q$);
reset role;

-- A student can log only their own AI usage, and cannot read usage at all.
select pg_temp.login('student01@example.org');
select pg_temp.expect_refused('student logs usage for someone else',
  $q$insert into public.ai_usage(profile_id, job, provider, model, prompt_version)
     values ((select id from public.profile where email = 'teacher.two@example.org'), 'tutor', 'anthropic', 'x', 'v1')$q$);
insert into public.ai_usage(profile_id, job, provider, model, prompt_version)
  values (app.me(), 'tutor', 'anthropic', 'claude-haiku-5-5', 'tutor_v1');
select pg_temp.expect('student reads usage', (select count(*) from public.ai_usage), 0);
reset role;

-- Placement only reads readiness; the student's teacher marks it, and it is audited.
select pg_temp.login('placement.demo@example.org');
select pg_temp.expect_refused('placement cannot mark ready',
  'select public.set_placement_ready((select id from public.enrolment order by created_at limit 1), true)');
reset role;
select pg_temp.login('teacher.one@example.org');
select public.set_placement_ready((select e.id from public.enrolment e where app.teaches(e.batch_id) and not e.placement_ready order by e.created_at limit 1), true);
reset role;
select pg_temp.expect('placement change audited', (select count(*) from public.audit_event where action = 'set_placement_ready'), 1);

-- Signed-out visitors read nothing.
set role anon;
select pg_temp.expect_refused('anon reads profiles', 'select count(*) from public.profile');
reset role;

-- ---------------------------------------------------------------- 0002 plans
-- teacher.one drafts and approves a plan for the Panaah batch; others are limited.
reset role;
insert into public.learning_plan (batch_id, cadence, starts_on, source, status)
select id, 'weekly', starts_on, 'manual', 'approved' from public.batch where name = 'Panaah Data Analytics 2026-27';
insert into public.plan_unit (plan_id, seq, title)
select id, 1, 'Week one' from public.learning_plan;
insert into public.learning_plan (batch_id, cadence, starts_on, source, status)
select id, 'weekly', starts_on, 'manual', 'draft' from public.batch where name = 'Panaah Data Analytics 2026-27';

select pg_temp.login('student01@example.org');
select pg_temp.expect('student sees approved plan only',
  (select count(*) from public.learning_plan where batch_id = (select id from public.batch where name = 'Panaah Data Analytics 2026-27')),
  case when (select batch_id from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student01@example.org')
            = (select id from public.batch where name = 'Panaah Data Analytics 2026-27') then 1 else 0 end);
select pg_temp.expect_refused('student approves a plan',
  $q$select public.approve_plan((select id from public.learning_plan where status = 'draft' limit 1))$q$);
reset role;

select pg_temp.login('teacher.two@example.org');
select pg_temp.expect('other teacher cannot see Panaah plans', (select count(*) from public.learning_plan), 0);
select pg_temp.expect('other teacher cannot add Panaah break',
  pg_temp.rows_changed($q$insert into public.plan_break (batch_id, kind, label, starts_on, ends_on)
    select id, 'holiday', 'x', '2027-01-01', '2027-01-02' from public.batch where name = 'Panaah Data Analytics 2026-27'$q$), 0);
reset role;

select pg_temp.login('teacher.one@example.org');
select public.approve_plan((select id from public.learning_plan where status = 'draft'));
select pg_temp.expect('approval archives the old plan',
  (select count(*) from public.learning_plan where status = 'approved'), 1);
insert into public.plan_break (batch_id, kind, label, starts_on, ends_on)
  select id, 'holiday', 'Diwali', '2027-01-01', '2027-01-02' from public.batch where name = 'Panaah Data Analytics 2026-27';
reset role;
select pg_temp.expect('approval audited', (select count(*) from public.audit_event where action = 'approve_plan'), 1);

select pg_temp.login('student01@example.org');
select pg_temp.expect('student calls today', public.my_ai_calls_today('tutor'), 1);
reset role;

-- ---------------------------------------------------------------- 0003 tutor
reset role;
insert into public.content_chunk (programme_id, source_title, source_kind, heading, body)
select id, 'Mean, Median and Mode', 'slides', 'Mean', 'The mean is the average: add all values and divide by how many there are.'
from public.programme limit 1;

select pg_temp.login('student01@example.org');
select pg_temp.expect('student finds content by plain words',
  (select count(*) from public.search_content((select programme_id from public.content_chunk limit 1), 'how do I find the average?')), 1);
insert into public.tutor_message (student_id, question, answer) values (app.me(), 'q', 'a');
select pg_temp.expect('student cannot write content',
  pg_temp.rows_changed($q$update public.content_chunk set body = 'x'$q$), 0);
reset role;

select set_config('t.s1', (select id::text from public.profile where email = 'student01@example.org'), false);
select pg_temp.login('student02@example.org');
select pg_temp.expect('other student cannot read tutor questions', (select count(*) from public.tutor_message), 0);
select pg_temp.expect_refused('student cannot write as another',
  $q$insert into public.tutor_message (student_id, question, answer) values (current_setting('t.s1')::uuid, 'q', 'a')$q$);
reset role;

select pg_temp.login('teacher.one@example.org');
select pg_temp.expect('teacher cannot read tutor questions', (select count(*) from public.tutor_message), 0);
reset role;

-- ---------------------------------------------------------------- 0004 talk to us
reset role;
select set_config('t.t1', (select id::text from public.profile where email = 'teacher.one@example.org'), false);
select set_config('t.t2', (select id::text from public.profile where email = 'teacher.two@example.org'), false);

select pg_temp.login('student01@example.org');
insert into public.support_request (student_id, topic, subject) values (app.me(), 'course', 'Falling behind on Pandas');
insert into public.support_request (student_id, topic, subject, about_teacher_id)
  values (app.me(), 'concern', 'Concern about a class', current_setting('t.t1')::uuid);
select pg_temp.expect_refused('student cannot open a request already assigned',
  $q$insert into public.support_request (student_id, topic, subject, assigned_to) values (app.me(), 'other', 'xyz', current_setting('t.t2')::uuid)$q$);
select pg_temp.expect_refused('student cannot change status', $q$select public.support_update((select id from public.support_request limit 1), 'closed')$q$);
reset role;
-- A concern goes to founders only (0011); a course question to ops and founders.
select pg_temp.expect('ops notified of the course request only',
  (select count(*) from public.notification n join public.profile p on p.id = n.profile_id where p.email = 'ops.demo@example.org' and n.kind = 'support_new'), 1);
insert into public.profile (email, full_name, role) values ('founder@example.org', 'Founder Demo', 'super_admin');
insert into auth.users(email) values ('founder@example.org');

select pg_temp.login('student02@example.org');
select pg_temp.expect('other student sees no requests', (select count(*) from public.support_request), 0);
reset role;

select pg_temp.login('partner.panaah@example.org');
select pg_temp.expect('partner sees no requests', (select count(*) from public.support_request), 0);
reset role;

select pg_temp.login('ops.demo@example.org');
select pg_temp.expect('ops sees only the course request', (select count(*) from public.support_request), 1);
select public.support_update((select id from public.support_request where topic = 'course'), 'seen', current_setting('t.t1')::uuid);
reset role;
select pg_temp.login('founder@example.org');
select pg_temp.expect('founder sees both requests', (select count(*) from public.support_request), 2);
select pg_temp.expect_refused('founder cannot assign a concern to the teacher it is about',
  $q$select public.support_update((select id from public.support_request where topic = 'concern'), null, current_setting('t.t1')::uuid)$q$);
select public.support_update((select id from public.support_request where topic = 'concern'), 'seen', current_setting('t.t2')::uuid);
reset role;

select pg_temp.login('teacher.one@example.org');
select pg_temp.expect('assigned teacher sees only their request', (select count(*) from public.support_request), 1);
insert into public.support_message (request_id, author_id, body)
  select id, app.me(), 'Let us meet after class.' from public.support_request;
reset role;
select pg_temp.expect('reply marks request replied',
  (select count(*) from public.support_request where topic = 'course' and status = 'replied'), 1);
select pg_temp.expect('student told about reply',
  (select count(*) from public.notification n join public.profile p on p.id = n.profile_id where p.email = 'student01@example.org'), 1);

select pg_temp.login('teacher.two@example.org');
select pg_temp.expect('other teacher sees the concern assigned to them only', (select count(*) from public.support_request), 1);
reset role;

-- feedback: anonymous to teachers, comments hidden under 3 answers
reset role;
select set_config('t.bt', (select t.email from public.enrolment e
  join public.profile p on p.id = e.student_id
  join public.batch_teacher bt on bt.batch_id = e.batch_id
  join public.profile t on t.id = bt.teacher_id
  where p.email = 'student01@example.org' order by t.email limit 1), false);
select set_config('t.ot', (select email from public.profile where role = 'teacher' and not exists (
  select 1 from public.batch_teacher bt join public.enrolment e on e.batch_id = bt.batch_id
  join public.profile p on p.id = e.student_id
  where bt.teacher_id = profile.id and p.email = 'student01@example.org') order by email limit 1), false);

select pg_temp.login(current_setting('t.bt'));
insert into public.feedback_form (batch_id, title, questions)
select e.batch_id, 'Week 4 check-in', '[{"id":"q1","kind":"rating","label":"Pace"},{"id":"q2","kind":"text","label":"Anything else?"}]'
from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student01@example.org';
reset role;

select pg_temp.login('student01@example.org');
insert into public.feedback_response (form_id, student_id, answers) select id, app.me(), '{"q1":4,"q2":"More examples please"}' from public.feedback_form;
reset role;

select pg_temp.login(current_setting('t.bt'));
select pg_temp.expect('teacher cannot read raw responses', (select count(*) from public.feedback_response), 0);
select pg_temp.expect('teacher sees average', ((public.feedback_summary((select id from public.feedback_form))->'questions'->0->>'average') = '4.00')::int, 1);
select pg_temp.expect('comments hidden below 3 answers', ((public.feedback_summary((select id from public.feedback_form))->>'comments_hidden') = 'true')::int, 1);
reset role;

select pg_temp.login(current_setting('t.ot'));
select pg_temp.expect_refused('other teacher cannot summarise', $q$select public.feedback_summary((select id from public.feedback_form))$q$);
reset role;

-- ---------------------------------------------------------------- 0005 interviews
select pg_temp.login('teacher.two@example.org');
select pg_temp.expect_refused('teacher cannot start an interview', $q$select public.start_interview('X','X','Hello there?','a')$q$);
reset role;

select pg_temp.login('student01@example.org');
select set_config('t.s1', public.start_interview('TQC_DA_ROLE', 'Mock', 'Hello, tell me about yourself?', 'about')::text, false);
select pg_temp.expect('starting again resumes the same interview',
  (public.start_interview('TQC_DA_ROLE', 'Mock', 'Hello?', 'about') = current_setting('t.s1')::uuid)::int, 1);
select pg_temp.expect('opening line written', (select count(*) from public.interview_turn), 1);
insert into public.interview_turn (session_id, seq, speaker, text, elapsed_ms, input_mode)
  values (current_setting('t.s1')::uuid, 1, 'learner', 'I am a student of data analytics from Pune', 5000, 'text');
select pg_temp.expect('answer counts as attempt 1', (select used from public.interview_allowance(app.me(), 'english')), 1);
select pg_temp.expect('two attempts allowed', (select allowed from public.interview_allowance(app.me(), 'english')), 2);
select pg_temp.expect('student cannot write a score directly', pg_temp.rows_changed($q$update public.interview_session set percent = 100$q$), 0);
select pg_temp.expect_refused('cannot save a report before scoring',
  $q$select public.save_interview_report(current_setting('t.s1')::uuid, 'scored', 90, 'B2', '{}')$q$);
select pg_temp.expect('scoring begins', public.begin_interview_scoring(current_setting('t.s1')::uuid)::int, 1);
select pg_temp.expect_refused('no turns once scoring',
  $q$insert into public.interview_turn (session_id, seq, speaker, text, elapsed_ms) values (current_setting('t.s1')::uuid, 2, 'learner', 'more words', 9000)$q$);
select public.save_interview_report(current_setting('t.s1')::uuid, 'scored', 55, 'Intermediate (B1)', '{"next_goal":"x"}');
select pg_temp.expect('unverified from own session', (select count(*) from public.interview_session where verified = false and state = 'scored'), 1);
select pg_temp.expect_refused('cannot overwrite a saved report',
  $q$select public.save_interview_report(current_setting('t.s1')::uuid, 'scored', 99, 'C1', '{}')$q$);
select pg_temp.expect_refused('student cannot grant themselves attempts',
  $q$select public.grant_interview_attempt(app.me(), 'english', 'please')$q$);
-- second attempt, then the cap
select set_config('t.s2', public.start_interview('CV_INTRO', 'Intro', 'Hi?', 'name')::text, false);
insert into public.interview_turn (session_id, seq, speaker, text, elapsed_ms) values (current_setting('t.s2')::uuid, 1, 'learner', 'hello', 1000);
select public.begin_interview_scoring(current_setting('t.s2')::uuid);
select pg_temp.expect_refused('third attempt refused', $q$select public.start_interview('CV_JOB', 'Job', 'Hi?', 'interest')$q$);
reset role;
-- A dropped interview under 3 minutes gives the attempt back (0011).
update public.interview_session set state = 'abandoned', started_at = now() - interval '2 minutes', ended_at = now()
 where id = current_setting('t.s2')::uuid;
select pg_temp.login('student01@example.org');
select pg_temp.expect('short drop not counted', (select used from public.interview_allowance(app.me(), 'english')), 1);
reset role;
update public.interview_session set started_at = now() - interval '10 minutes' where id = current_setting('t.s2')::uuid;
select pg_temp.login('student01@example.org');
select pg_temp.expect('longer drop counted', (select used from public.interview_allowance(app.me(), 'english')), 2);
reset role;

select pg_temp.login('student01@example.org');
select pg_temp.expect('student reads own transcript', (select count(*) from public.interview_turn), 4);
reset role;
select pg_temp.login(current_setting('t.bt'));
select pg_temp.expect('their teacher reads the transcript', (select count(*) from public.interview_turn), 4);
select public.grant_interview_attempt((select id from public.profile where email = 'student01@example.org'), 'english', 'Was unwell during attempt 2');
reset role;
select pg_temp.login(current_setting('t.ot'));
select pg_temp.expect('other teacher sees no transcript', (select count(*) from public.interview_turn), 0);
select pg_temp.expect_refused('other teacher cannot grant',
  $q$select public.grant_interview_attempt((select id from public.profile where email = 'student01@example.org'), 'english', 'x y z')$q$);
reset role;
select pg_temp.login('partner.panaah@example.org');
select pg_temp.expect('partner never reads transcripts', (select count(*) from public.interview_turn), 0);
reset role;
select pg_temp.login('placement.demo@example.org');
select pg_temp.expect('placement sees scores', (select count(*) from public.interview_session), 2);
select pg_temp.expect('placement does not read transcripts', (select count(*) from public.interview_turn), 0);
select public.record_technical_result((select id from public.profile where email = 'student01@example.org'), 72, 'Good', 'NG round 1', '2026-12-10');
reset role;
select pg_temp.login('student01@example.org');
select pg_temp.expect('grant allows a third attempt', (select allowed from public.interview_allowance(app.me(), 'english')), 3);
select pg_temp.expect('student told about the grant', (select count(*) from public.notification where kind = 'interview'), 1);
select pg_temp.expect('student sees technical result', (select count(*) from public.interview_session where kind = 'technical' and percent = 72), 1);
reset role;
select pg_temp.expect('grant and result audited',
  (select count(*) from public.audit_event where action in ('grant_interview_attempt','record_technical_result')), 2);

-- ---------------------------------------------------------------- 0006 admin
select pg_temp.login('ops.demo@example.org');
select pg_temp.expect('ops cannot edit profiles directly',
  pg_temp.rows_changed($q$update public.profile set role = 'super_admin' where email = 'ops.demo@example.org'$q$), 0);
select pg_temp.expect_refused('ops cannot invite a super admin',
  $q$select public.save_staff(null, 'super_admin', 'boss@example.org', 'Boss', null, null, true, null, null, null, null, null, null, null)$q$);
select pg_temp.expect_refused('ops cannot invite ops',
  $q$select public.save_staff(null, 'ops', 'ops2@example.org', 'Ops Two', null, null, true, null, null, null, null, null, null, null)$q$);
select public.save_staff(null, 'teacher', 'New.Teacher@example.org', 'New Teacher', null, null, true, null, null, null, null, null, null, null);
select pg_temp.expect('invited email stored lower case', (select count(*) from public.profile where email = 'new.teacher@example.org'), 1);
select pg_temp.expect_refused('duplicate email refused',
  $q$select public.save_staff(null, 'teacher', 'new.teacher@EXAMPLE.org', 'Again', null, null, true, null, null, null, null, null, null, null)$q$);
select pg_temp.expect_refused('ops cannot change a role',
  $q$select public.save_staff((select id from public.profile where email = 'new.teacher@example.org'), 'placement', 'new.teacher@example.org', 'New Teacher', null, null, true, null, null, null, null, null, null, null)$q$);
select public.save_staff((select id from public.profile where email = 'new.teacher@example.org'), 'teacher', 'new.teacher@example.org', 'Asha Teacher', null, null, true, null, null, null, null, null, null, null);
select public.set_partner_teacher((select b.partner_id from public.enrolment e join public.batch b on b.id = e.batch_id join public.profile p on p.id = e.student_id where p.email = 'student01@example.org'),
  (select id from public.profile where email = 'new.teacher@example.org'), true);
select public.set_batch_teacher((select batch_id from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student01@example.org'),
  (select id from public.profile where email = 'new.teacher@example.org'), true);
reset role;

select pg_temp.login('new.teacher@example.org');
reset role;
insert into auth.users(email) values ('new.teacher@example.org');
select pg_temp.login('new.teacher@example.org');
select pg_temp.expect('new teacher linked on first sign-in and sees their batch', (select count(*) from public.batch), 1);
select pg_temp.expect('teacher adds a new student to their batch',
  (public.add_student_to_batch((select batch_id from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student01@example.org'),
    'fresh.student@example.org', 'Fresh Student', '{"degree":"BCom"}') = 'added')::int, 1);
select pg_temp.expect('adding again is harmless',
  (public.add_student_to_batch((select batch_id from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student01@example.org'),
    'fresh.student@example.org', 'Fresh Student', '{}') = 'already')::int, 1);
select pg_temp.expect_refused('teacher cannot add a staff email as a student',
  $q$select public.add_student_to_batch((select id from public.batch limit 1), 'ops.demo@example.org', 'X', '{}')$q$);
select pg_temp.expect_refused('teacher cannot add to a batch they do not teach',
  $q$select public.add_student_to_batch((select b.id from public.batch b where not app.teaches(b.id) limit 1), 'x@example.org', 'X', '{}')$q$);
select pg_temp.expect_refused('teacher cannot assign teachers',
  $q$select public.set_batch_teacher((select id from public.batch limit 1), app.me(), true)$q$);
reset role;

select pg_temp.login('placement.demo@example.org');
select pg_temp.expect_refused('placement cannot invite people',
  $q$select public.save_staff(null, 'teacher', 'p@example.org', 'P', null, null, true, null, null, null, null, null, null, null)$q$);
reset role;
select pg_temp.expect('admin actions audited',
  (select count(*) from public.audit_event where action in ('save_staff','set_batch_teacher','add_student_to_batch')), 4);

-- ---------------------------------------------------------------- 0007 tracking
-- Older registers: ops (teachers may only change the last 7 days, 0011).
select pg_temp.login('ops.demo@example.org');
select public.save_attendance(b.id, current_date - (7 * k), 'Week ' || k,
  (select jsonb_agg(jsonb_build_object('student', e.student_id,
     'status', case when p.email = 'student01@example.org' and k > 0 then 'absent' else 'present' end))
     from public.enrolment e join public.profile p on p.id = e.student_id where e.batch_id = b.id and e.status = 'active'))
  from (select e.batch_id as id from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student01@example.org') b, generate_series(0, 4) k;
reset role;
select pg_temp.login('teacher.two@example.org');
select pg_temp.expect('five registers recorded', (select count(*) from public.attendance_session), 5);
select pg_temp.expect_refused('teacher cannot change a class 8 days ago',
  $q$select public.save_attendance((select batch_id from public.attendance_session limit 1), current_date - 8, null, '[]')$q$);
select pg_temp.expect_refused('no attendance for a future date',
  $q$select public.save_attendance((select batch_id from public.attendance_session limit 1), current_date + 1, null, '[]')$q$);
select pg_temp.expect('re-saving a day updates rather than duplicates',
  (public.save_attendance((select batch_id from public.attendance_session limit 1), current_date, 'Again', '[]'::jsonb) = 0)::int, 1);
select pg_temp.expect('session count unchanged', (select count(*) from public.attendance_session), 5);
select pg_temp.expect_refused('teacher cannot take a register for another batch',
  $q$select public.save_attendance((select b.id from public.batch b where not app.teaches(b.id) limit 1), current_date, null, '[]')$q$);
select pg_temp.expect('teacher cannot write marks directly',
  pg_temp.rows_changed($q$update public.attendance_mark set status = 'present'$q$), 0);
reset role;

select pg_temp.expect('low attendance student told once',
  (select count(*) from public.notification n join public.profile p on p.id = n.profile_id
    where p.email = 'student01@example.org' and n.kind = 'low_attendance'), 1);

select pg_temp.login('student01@example.org');
select pg_temp.expect('student sees own marks only',
  (select count(distinct student_id) from public.attendance_mark), 1);
select pg_temp.expect('student attendance is 25% (1 of the 4 classes in the last 4 weeks)',
  (select percent from public.attendance_summary((select batch_id from public.attendance_session limit 1))), 25);
insert into public.placement_interview (student_id, company, held_on, stage, entered_by)
  values (app.me(), 'Example Pvt Ltd', current_date, 'interviewed', app.me());
select pg_temp.expect_refused('student cannot log for someone else',
  $q$insert into public.placement_interview (student_id, company, held_on, stage, entered_by)
     values ((select id from public.profile where email = 'student02@example.org'), 'X', current_date, 'applied', app.me())$q$);
reset role;

select pg_temp.login('partner.panaah@example.org');
select pg_temp.expect_refused('partner cannot log interviews for another partner''s student',
  $q$insert into public.placement_interview (student_id, company, held_on, stage, entered_by)
     values ((select id from public.profile where email = 'student01@example.org'), 'X', current_date, 'applied', app.me())$q$);
reset role;

select pg_temp.login('placement.demo@example.org');
select pg_temp.expect('placement sees the student''s logged interview', (select count(*) from public.placement_interview), 1);
update public.placement_interview set stage = 'offer';
select pg_temp.expect('placement updates the stage', (select count(*) from public.placement_interview where stage = 'offer'), 1);
reset role;

-- ---------------------------------------------------------------- 0008 reports
select pg_temp.login('ops.demo@example.org');
select public.update_setting('attendance.threshold_percent', '80');
select pg_temp.expect('ops changes the attendance line',
  (select (value::text)::int from public.app_setting where key = 'attendance.threshold_percent'), 80);
select pg_temp.expect_refused('ops cannot change AI settings',
  $q$select public.update_setting('ai.monthly_cap_usd', '500')$q$);
select pg_temp.expect_refused('out-of-range value refused',
  $q$select public.update_setting('attendance.threshold_percent', '150')$q$);
select pg_temp.expect_refused('unknown setting refused',
  $q$select public.update_setting('anything.else', '1')$q$);
select pg_temp.expect_refused('technical link must be https',
  $q$select public.update_setting('interview.technical_url', '"javascript:alert(1)"')$q$);
select public.update_setting('attendance.threshold_percent', '75');
select pg_temp.expect_refused('signed-in users cannot run the reminder job',
  $q$select app.send_due_reminders()$q$);
reset role;

-- Reminders: one assignment due in 30 hours, one overdue; each reminder sent once.
insert into public.coursework (batch_id, source, external_id, title, due_at, max_points)
select e.batch_id, 'sample', 'T1', 'Test due soon', now() + interval '30 hours', 10
  from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student02@example.org';
insert into public.coursework (batch_id, source, external_id, title, due_at, max_points)
select e.batch_id, 'sample', 'T2', 'Test overdue', now() - interval '3 hours', 10
  from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student02@example.org';
insert into public.submission (coursework_id, student_id, state)
select c.id, p.id, 'assigned' from public.coursework c, public.profile p
 where c.external_id in ('T1','T2') and p.email = 'student02@example.org';
select pg_temp.expect('two reminders sent', app.send_due_reminders(), 2);
select pg_temp.expect('running again sends nothing new', app.send_due_reminders(), 0);
select pg_temp.expect('weekly notice reaches every active person once',
  (app.announce_weekly_reports() = (select count(*) from public.profile where active))::int, 1);
select pg_temp.expect('weekly notice not repeated', app.announce_weekly_reports(), 0);

-- ---------------------------------------------------------------- 0009 setting check
select pg_temp.login('ops.demo@example.org');
select public.update_setting('interview.technical_url', '"https://example.org/technical-interview"');
select pg_temp.expect('a valid https link saves',
  (select (value #>> '{}') = 'https://example.org/technical-interview' from public.app_setting where key = 'interview.technical_url')::int, 1);
select pg_temp.expect('check_setting accepts a good model id', (app.check_setting('ai.model.tutor', '"claude-haiku-5-5"') is null)::int, 1);
select pg_temp.expect('check_setting refuses a bad link with a message',
  (app.check_setting('interview.technical_url', '"javascript:alert(1)"') = 'Enter a full https:// web address.')::int, 1);
reset role;

-- ---------------------------------------------------------------- 0010 partner journey
-- Ops: a new partner with two contacts, a partner teacher, a batch.
select pg_temp.login('ops.demo@example.org');
create temp table t_ids (k text primary key, id uuid);
grant all on t_ids to authenticated;
insert into t_ids values ('np', public.save_partner(null, 'New Partner Trust', 'nonprofit', '12 MG Road', 'Pune', 'Maharashtra', '411001'));
insert into t_ids values ('c1', public.save_partner_contact(null, (select id from t_ids where k='np'), 'First Contact', 'Lead', '+919000000001', null, false, null, null, null, null, null));
select pg_temp.expect('first contact becomes primary', (select is_primary::int from public.partner_contact where id = (select id from t_ids where k='c1')), 1);
insert into t_ids values ('c2', public.save_partner_contact(null, (select id from t_ids where k='np'), 'Second Contact', null, null, 'second@example.org', true, 'Prefers calls', null, 'Pune', null, null));
select pg_temp.expect('making another primary leaves exactly one',
  (select count(*) from public.partner_contact where partner_id = (select id from t_ids where k='np') and is_primary), 1);
select pg_temp.expect('the new one is primary', (select is_primary::int from public.partner_contact where id = (select id from t_ids where k='c2')), 1);
select pg_temp.expect_refused('bad phone refused',
  $q$select public.save_partner_contact(null, (select id from t_ids where k='np'), 'X', null, '12345', null, false, null, null, null, null, null)$q$);
select pg_temp.expect_refused('contact needs phone or email',
  $q$select public.save_partner_contact(null, (select id from t_ids where k='np'), 'X', null, null, null, false, null, null, null, null, null)$q$);
select public.remove_partner_contact((select id from t_ids where k='c2'));
select pg_temp.expect('removing the primary passes it on', (select is_primary::int from public.partner_contact where id = (select id from t_ids where k='c1')), 1);
insert into t_ids values ('pa', public.save_staff(null, 'partner', 'np.admin@example.org', 'NP Admin', (select id from t_ids where k='np'), 'admin', true, null, null, null, null, null, null, null));
insert into t_ids values ('pt', public.save_staff(null, 'teacher', 'np.teacher@example.org', 'NP Teacher', (select id from t_ids where k='np'), null, true, '9876543210', 'MCA', 'Strong in SQL', null, 'Pune', null, null));
reset role;
select pg_temp.expect_refused('phone must be stored normalised', $q$update public.staff_detail set phone = '9876543210'$q$);
insert into auth.users(email) values ('np.admin@example.org');

-- Partner admin of the new partner manages only their own organisation.
select pg_temp.login('np.admin@example.org');
select pg_temp.expect('partner admin edits own partner',
  (public.save_partner((select id from t_ids where k='np'), 'New Partner Trust (Pune)', 'nonprofit', null, 'Pune', null, null) is not null)::int, 1);
select pg_temp.expect_refused('partner admin cannot change own type',
  $q$select public.save_partner((select id from t_ids where k='np'), 'New Partner Trust', 'college', null, null, null, null)$q$);
select pg_temp.expect_refused('partner admin cannot edit another partner',
  $q$select public.save_partner((select id from public.partner_org where name = 'Panaah'), 'Hacked', 'nonprofit', null, null, null, null)$q$);
select pg_temp.expect_refused('partner admin cannot archive',
  $q$select public.set_partner_active((select id from t_ids where k='np'), false)$q$);
insert into t_ids values ('nb', public.save_batch(null, (select id from t_ids where k='np'), (select id from public.programme where code = 'TQDA-01'),
  'NP Batch 1', current_date - 10, current_date + 80, 'weekly', 'https://classroom.google.com/c/ODkwNTcwNDgyMTU1', '[{"weekday":1,"start":"10:00","end":"12:00"}]'));
select pg_temp.expect('classroom id decoded from the link', (select (classroom_course_id = '890570482155')::int from public.batch where id = (select id from t_ids where k='nb')), 1);
select pg_temp.expect('classroom link stored as content', (select count(*) from public.batch_resource where batch_id = (select id from t_ids where k='nb') and kind = 'classroom'), 1);
select pg_temp.expect('timetable stored', (select count(*) from public.batch_class_slot where batch_id = (select id from t_ids where k='nb')), 1);
select pg_temp.expect_refused('batch on another partner refused',
  $q$select public.save_batch(null, (select id from public.partner_org where name = 'Panaah'), (select id from public.programme limit 1), 'X', current_date, current_date + 10, 'weekly', null, null)$q$);
select pg_temp.expect_refused('class must end after it starts',
  $q$select public.save_batch((select id from t_ids where k='nb'), (select id from t_ids where k='np'), (select id from public.programme where code = 'TQDA-01'), 'NP Batch 1', current_date - 10, current_date + 80, 'weekly', null, '[{"weekday":2,"start":"12:00","end":"11:00"}]')$q$);
select public.set_batch_teacher((select id from t_ids where k='nb'), (select id from t_ids where k='pt'), true);
select pg_temp.expect('first teacher becomes lead', (select is_lead::int from public.batch_teacher where batch_id = (select id from t_ids where k='nb')), 1);
select pg_temp.expect_refused('TQC teacher not linked to this partner is refused',
  $q$select public.set_batch_teacher((select id from t_ids where k='nb'), (select id from public.profile where email = 'teacher.two@example.org'), true)$q$);
select pg_temp.expect('partner admin adds a student', (public.add_student_to_batch((select id from t_ids where k='nb'), 'np.student@example.org', 'NP Student', '{}') = 'added')::int, 1);
select pg_temp.expect('partner admin posts an announcement', (public.post_announcement((select id from t_ids where k='nb'), 'Class moved to room 4', 'From Monday.') is not null)::int, 1);
-- 0020: a partner user sees notes on their own partner's teachers (not on TQC teachers).
select pg_temp.expect('partner sees own teacher details, with notes',
  (select count(*) from public.staff_details(array[(select id from t_ids where k='pt')]) where phone = '+919876543210' and notes = 'Strong in SQL'), 1);
select pg_temp.expect('partner does not see notes on a TQC teacher',
  (select count(*) from public.staff_details(array[(select id from public.profile where email = 'teacher.one@example.org')]) where notes is not null), 0);
select pg_temp.expect('partner admin reads own contacts only', (select count(*) from public.partner_contact where active), 1);
select pg_temp.expect_refused('partner cannot edit a TQC teacher',
  $q$select public.save_staff((select id from public.profile where email = 'teacher.one@example.org'), 'teacher', 'teacher.one@example.org', 'X', (select id from t_ids where k='np'), null, true, null, null, null, null, null, null, null)$q$);
select pg_temp.expect_refused('last partner admin cannot step down',
  $q$select public.save_staff(app.me(), 'partner', 'np.admin@example.org', 'NP Admin', (select id from t_ids where k='np'), 'viewer', true, null, null, null, null, null, null, null)$q$);
insert into t_ids values ('pv', public.save_staff(null, 'partner', 'np.viewer@example.org', 'NP Viewer', (select id from t_ids where k='np'), 'viewer', true, null, null, null, null, null, null, null));
select pg_temp.expect('partner admin sees no Panaah data', (select count(*) from public.batch where partner_id = (select id from public.partner_org where name = 'Panaah')), 0);
reset role;

insert into auth.users(email) values ('np.viewer@example.org');
select pg_temp.login('np.viewer@example.org');
select pg_temp.expect('viewer sees the batch', (select count(*) from public.batch), 1);
select pg_temp.expect_refused('viewer cannot post', $q$select public.post_announcement((select id from public.batch limit 1), 'Hello all', null)$q$);
select pg_temp.expect_refused('viewer cannot add contacts',
  $q$select public.save_partner_contact(null, app.my_partner(), 'X', null, '+919000000002', null, false, null, null, null, null, null)$q$);
reset role;

-- Students never read staff details; teachers read none beyond their own.
select pg_temp.login('student01@example.org');
select pg_temp.expect('student reads no staff details', (select count(*) from public.staff_detail) + (select count(*) from public.staff_details(array(select id from public.profile))), 0);
select pg_temp.expect('student reads no partner contacts', (select count(*) from public.partner_contact), 0);
reset role;

-- Holidays move the batch end date, and removing them moves it back.
select pg_temp.login('ops.demo@example.org');
insert into public.plan_break (batch_id, kind, label, starts_on, ends_on, created_by)
values ((select id from t_ids where k='nb'), 'holiday', 'Two weeks off', current_date + 20, current_date + 33, app.me());
select pg_temp.expect('a 14-day break moves the end 14 days',
  (select (ends_on - planned_ends_on) from public.batch where id = (select id from t_ids where k='nb')), 14);
delete from public.plan_break where label = 'Two weeks off';
select pg_temp.expect('removing it moves the end back',
  (select (ends_on - planned_ends_on) from public.batch where id = (select id from t_ids where k='nb')), 0);
select pg_temp.expect_refused('cannot archive a batch with active students',
  $q$select public.set_batch_archived((select id from t_ids where k='nb'), true)$q$);
select pg_temp.expect_refused('cannot archive a partner with running batches',
  $q$select public.set_partner_active((select id from t_ids where k='np'), false)$q$);
reset role;
select pg_temp.expect('students alerted to the date change',
  ((select count(*) from public.notification n join public.profile p on p.id = n.profile_id where p.email = 'np.student@example.org' and n.kind = 'batch_dates') >= 1)::int, 1);
select pg_temp.expect('0010 changes audited',
  (select count(distinct action) from public.audit_event where action in ('save_partner','save_partner_contact','remove_partner_contact','save_staff','save_batch','set_batch_teacher','post_announcement')), 7);

-- ---------------------------------------------------------------- 0011 students, placement, founders
-- Life cycle: ending a place needs a reason; completing opens the exit form and allows a certificate.
select pg_temp.login('teacher.two@example.org');
select pg_temp.expect_refused('ending a place needs a reason',
  $q$select public.end_enrolment((select e.id from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student02@example.org'), 'completed', '')$q$);
select public.end_enrolment((select e.id from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student02@example.org'), 'completed', 'Finished all modules');
select pg_temp.expect('exit feedback form created', (select count(*) from public.feedback_form where title = 'End of course feedback'), 1);
insert into t_ids values ('cert', null);
update t_ids set id = (select e.id from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student02@example.org') where k = 'cert';
select pg_temp.expect('certificate issued', (length(public.issue_certificate((select id from t_ids where k='cert'))) = 10)::int, 1);
select pg_temp.expect_refused('no certificate before completion',
  $q$select public.issue_certificate((select e.id from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student03@example.org'))$q$);
select pg_temp.expect_refused('teacher cannot transfer between partners', $q$select public.transfer_student((select id from public.enrolment where status = 'active' and app.teaches(batch_id) limit 1), (select id from public.batch where not app.teaches(id) limit 1), 'Moving city')$q$);
select pg_temp.expect_refused('teacher cannot read founder impact numbers', $q$select 1/0 where public.impact_numbers() is null$q$);
reset role;
select set_config('t.code', (select code from public.certificate limit 1), false);
set role anon;
select pg_temp.expect('anyone can check a certificate',
  (select count(*) from public.verify_certificate(current_setting('t.code'))), 1);
select pg_temp.expect('a wrong code shows nothing', (select count(*) from public.verify_certificate('ZZZZZZZZZZ')), 0);
reset role;
insert into auth.users(email) values ('student02@example.org');
select pg_temp.login('student02@example.org');
select pg_temp.expect('alumni still see their batch', (select count(*) from public.batch), 1);
select pg_temp.expect('alumni get the same certificate code back',
  (public.issue_certificate((select id from t_ids where k='cert')) = (select code from public.certificate where revoked_at is null and enrolment_id = (select id from t_ids where k='cert')))::int, 1);
reset role;

-- Transfer by ops keeps one current place.
select pg_temp.login('ops.demo@example.org');
select public.transfer_student((select e.id from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student03@example.org'),
  (select id from t_ids where k='nb'), 'Moved to Pune');
select pg_temp.expect('transfer leaves one current place',
  (select count(*) from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student03@example.org' and e.status = 'active'), 1);
select pg_temp.expect('impact numbers for staff', ((public.impact_numbers() ->> 'completed')::int >= 1)::int, 1);
reset role;

-- Join link: a new signed-in person asks, the partner admin approves.
select pg_temp.login('np.admin@example.org');
insert into t_ids values ('jc', null);
select pg_temp.expect('join link made', (length(public.set_join_link((select id from t_ids where k='nb'), true)) = 8)::int, 1);
reset role;
select set_config('t.join', (select code from public.batch_join limit 1), false);
insert into auth.users(email) values ('joiner@example.org');
select pg_temp.login('joiner@example.org');
select pg_temp.expect('joiner asks', (public.request_join(current_setting('t.join'), 'Joiner Kumar', '98765 11111', '{}') = 'requested')::int, 1);
select pg_temp.expect('asking twice is harmless', (public.request_join(current_setting('t.join'), 'Joiner Kumar', null, '{}') = 'already_requested')::int, 1);
select pg_temp.expect('pending student sees no batch', (select count(*) from public.batch), 0);
reset role;
select pg_temp.login('np.admin@example.org');
select public.decide_join((select e.id from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'joiner@example.org'), true);
reset role;
select pg_temp.login('joiner@example.org');
select pg_temp.expect('approved student sees their batch', (select count(*) from public.batch), 1);
reset role;
select pg_temp.login('np.admin@example.org');
select public.set_join_link((select id from t_ids where k='nb'), false);
reset role;
insert into auth.users(email) values ('late@example.org');
select pg_temp.login('late@example.org');
select pg_temp.expect_refused('a switched-off link refuses', $q$select public.request_join(current_setting('t.join'), 'Late', null, '{}')$q$);
select pg_temp.expect('access request goes to ops', (public.request_access('Late Person', 'Wrong account') = 'asked')::int, 1);
select pg_temp.expect('asked again the same day', (public.request_access('Late Person', null) = 'already_asked')::int, 1);
reset role;

-- Teacher feedback goes only to founders.
select pg_temp.login('student01@example.org');
insert into public.support_request (student_id, topic, subject, about_teacher_id)
values (app.me(), 'teacher_feedback', 'About my teacher', (select id from public.profile where email = 'teacher.two@example.org'));
reset role;
select pg_temp.login('ops.demo@example.org');
select pg_temp.expect('ops cannot see founder-only feedback', (select count(*) from public.support_request where topic = 'teacher_feedback'), 0);
reset role;
select pg_temp.login('teacher.two@example.org');
select pg_temp.expect('the teacher named cannot see it', (select count(*) from public.support_request where topic = 'teacher_feedback'), 0);
reset role;
select pg_temp.expect('only founders were alerted',
  (select count(*) from public.notification n join public.profile p on p.id = n.profile_id
    where n.title = 'New feedback for founders' and p.role <> 'super_admin'), 0);

-- Settings for the placement suggestion are checked.
select pg_temp.login('ops.demo@example.org');
select pg_temp.expect_refused('bad English level refused', $q$select public.update_setting('placement.suggest_english', '"Z9"')$q$);
reset role;

-- ---------------------------------------------------------------- 0013 student details, technical start
-- A student fills in their own details; the plan's view of them follows.
select pg_temp.login('student01@example.org');
select public.save_student_details(app.me(), '{"phone":"98765 43210","degree":"BCom","year_of_study":"Final year","english_level":"B1","goals":"Data analyst job","device":"shared_phone","connectivity":"patchy","date_of_birth":"2009-05-01"}');
select pg_temp.expect('own details saved', (select count(*) from public.student_detail where profile_id = app.me() and phone = '+919876543210' and degree = 'BCom' and device = 'shared_phone'), 1);
select pg_temp.expect('plan background follows', (select count(*) from public.enrolment where student_id = app.me() and status = 'active' and background->>'english_level' = 'B1' and background->>'degree' = 'BCom'), 1);
select pg_temp.expect_refused('bad phone refused', $q$select public.save_student_details(app.me(), '{"phone":"12345"}')$q$);
select pg_temp.expect_refused('bad device refused', $q$select public.save_student_details(app.me(), '{"device":"tablet"}')$q$);
select pg_temp.expect_refused('cannot edit another student', $q$select public.save_student_details((select id from public.profile where email = 'student02@example.org'), '{"goals":"x"}')$q$);
select pg_temp.expect_refused('cannot record own parent consent', $q$select public.record_parent_consent(app.me(), true)$q$);
reset role;
select pg_temp.login('ops.demo@example.org');
select public.record_parent_consent((select id from public.profile where email = 'student01@example.org'), true);
select pg_temp.expect('staff record parent consent', (select count(*) from public.student_detail d join public.profile p on p.id = d.profile_id where p.email = 'student01@example.org' and d.parent_consent_on = current_date), 1);
select public.save_student_details((select id from public.profile where email = 'student01@example.org'), '{"phone":"98765 43210","degree":"BCom","goals":"Analyst"}');
select pg_temp.expect('staff edit keeps consent', (select count(*) from public.student_detail d join public.profile p on p.id = d.profile_id where p.email = 'student01@example.org' and d.parent_consent_on is not null and d.goals = 'Analyst'), 1);
reset role;
select pg_temp.login('placement.demo@example.org');
select pg_temp.expect('placement cannot read the details table', (select count(*) from public.student_detail), 0);
select pg_temp.expect('placement sees the phone only', (public.student_contact((select id from public.profile where email = 'student01@example.org')) = '+919876543210')::int, 1);
select pg_temp.expect_refused('placement cannot edit details', $q$select public.save_student_details((select id from public.profile where email = 'student01@example.org'), '{"goals":"x"}')$q$);
reset role;

-- A technical attempt counts when the student presses Start; the score goes on that attempt.
select pg_temp.login('student01@example.org');
select pg_temp.expect('one technical attempt used before', (select used from public.interview_allowance(app.me(), 'technical')), 1);
select public.start_technical_interview();
select pg_temp.expect('start counts as an attempt', (select used from public.interview_allowance(app.me(), 'technical')), 2);
select pg_temp.expect_refused('no third start', $q$select public.start_technical_interview()$q$);
reset role;
select pg_temp.login('ops.demo@example.org');
select pg_temp.expect_refused('only students start', $q$select public.start_technical_interview()$q$);
select public.record_technical_result((select id from public.profile where email = 'student01@example.org'), 64, 'Fair', 'NG round 2', '2026-12-11');
select pg_temp.expect('result attached to the started attempt',
  (select count(*) from public.interview_session s join public.profile p on p.id = s.student_id
    where p.email = 'student01@example.org' and s.kind = 'technical'), 2);
select pg_temp.expect('no started attempt left',
  (select count(*) from public.interview_session s join public.profile p on p.id = s.student_id
    where p.email = 'student01@example.org' and s.kind = 'technical' and s.state = 'started'), 0);
select pg_temp.expect('start is audited', (select count(*) from public.audit_event where action = 'start_technical_interview'), 1);
reset role;

-- ---- 0014 feedback, alerts
reset role;
select set_config('t.fb_s', (select id::text from public.profile where email = 'student01@example.org'), false);
select set_config('t.fb_b', (select batch_id::text from public.enrolment where student_id = current_setting('t.fb_s')::uuid and status = 'active' limit 1), false);
select set_config('t.fb_t', (select p.email from public.batch_teacher bt join public.profile p on p.id = bt.teacher_id
                              where bt.batch_id = current_setting('t.fb_b')::uuid limit 1), false);

-- Templates: staff read them, students don't, teachers can't change them.
select pg_temp.login(current_setting('t.fb_t'));
select pg_temp.expect('teacher sees the 3 templates', (select count(*) from public.feedback_template where active), 3);
select pg_temp.expect('teacher cannot edit templates',
  pg_temp.rows_changed($q$update public.feedback_template set title = title || '!'$q$), 0);
-- A choice question needs 2 to 6 distinct options.
select pg_temp.expect_refused('a choice question with one option is refused',
  $q$insert into public.feedback_form (batch_id, title, questions) values (current_setting('t.fb_b')::uuid, 'Bad form',
     '[{"id":"q1","kind":"choice","label":"Pick one","options":["Only"]}]')$q$);
select pg_temp.expect_refused('repeated options are refused',
  $q$insert into public.feedback_form (batch_id, title, questions) values (current_setting('t.fb_b')::uuid, 'Bad form',
     '[{"id":"q1","kind":"choice","label":"Pick one","options":["Yes","yes"]}]')$q$);
insert into public.feedback_form (batch_id, title, questions)
values (current_setting('t.fb_b')::uuid, 'Choice check-in',
  '[{"id":"q1","kind":"choice","label":"How is the pace?","options":["Too slow","Just right","Too fast"]},
    {"id":"q2","kind":"rating","label":"How clear were the classes?"}]');
reset role;
select pg_temp.expect('students of the batch are alerted when a form opens',
  (select count(*) from public.notification where profile_id = current_setting('t.fb_s')::uuid
     and kind = 'feedback_open' and title = 'New feedback form: Choice check-in'), 1);

select pg_temp.login('student01@example.org');
select pg_temp.expect('student cannot read templates', (select count(*) from public.feedback_template), 0);
select pg_temp.expect_refused('an answer that is not an option is refused',
  $q$insert into public.feedback_response (form_id, student_id, answers)
     values ((select id from public.feedback_form where title = 'Choice check-in'), app.me(), '{"q1":"Whatever"}')$q$);
insert into public.feedback_response (form_id, student_id, answers)
values ((select id from public.feedback_form where title = 'Choice check-in'), app.me(), '{"q1":"Just right","q2":4}');
reset role;
select pg_temp.login(current_setting('t.fb_t'));
select pg_temp.expect('summary counts each option',
  (select (o->>'count')::int from jsonb_array_elements(
     public.feedback_summary((select id from public.feedback_form where title = 'Choice check-in'))->'questions') q,
     jsonb_array_elements(q->'options') o where o->>'label' = 'Just right'), 1);
reset role;

-- A call request keeps the preferred time.
select pg_temp.login('student01@example.org');
insert into public.support_request (student_id, topic, mode, subject, preferred_time)
values (app.me(), 'placement', 'call', 'Call about placement', 'Weekday evenings after 6');
select pg_temp.expect('preferred time is saved',
  (select count(*) from public.support_request where preferred_time = 'Weekday evenings after 6'), 1);
reset role;

-- Plan behind: a 10-week plan that started 12 weeks ago with nothing done.
select pg_temp.expect('units due: 2 weekly units, no breaks, 15 days in',
  app.plan_units_due(current_date - 15, 'weekly', 10, '{}', current_date), 2);
select pg_temp.expect('a break pushes units later',
  app.plan_units_due(current_date - 15, 'weekly', 10, array[daterange(current_date - 15, current_date - 9, '[]')], current_date), 1);
select pg_temp.expect('not started yet', app.plan_units_due(current_date + 3, 'weekly', 10, '{}', current_date), -1);
insert into public.learning_plan (batch_id, student_id, cadence, starts_on, source, status, approved_at)
values (current_setting('t.fb_b')::uuid, current_setting('t.fb_s')::uuid, 'weekly', current_date - 84, 'adjusted', 'approved', now());
insert into public.plan_unit (plan_id, seq, title)
select lp.id, g, 'Unit ' || g from public.learning_plan lp, generate_series(1, 10) g
 where lp.student_id = current_setting('t.fb_s')::uuid and lp.status = 'approved';
select app.send_plan_behind_alerts();
select pg_temp.expect('a student behind the plan is alerted',
  (select count(*) from public.notification where profile_id = current_setting('t.fb_s')::uuid and kind = 'plan_behind'), 1);
select pg_temp.expect('their teacher gets a batch summary',
  (select count(*) from public.notification n join public.profile p on p.id = n.profile_id
    where p.email = current_setting('t.fb_t') and n.kind = 'plan_behind_batch'), 1);
select app.send_plan_behind_alerts();
select pg_temp.expect('at most one alert a week',
  (select count(*) from public.notification where profile_id = current_setting('t.fb_s')::uuid and kind = 'plan_behind'), 1);
select pg_temp.login('student01@example.org');
select pg_temp.expect_refused('students cannot run the alert job', $q$select app.send_plan_behind_alerts()$q$);
reset role;

-- ---- 0015 feedback template editing
reset role;
select set_config('t.ops', (select email from public.profile where role = 'ops' limit 1), false);
select pg_temp.login(current_setting('t.fb_t'));
select pg_temp.expect_refused('a teacher cannot save a template',
  $q$select public.save_feedback_template(null, 'Teacher tries', null, '[{"id":"q1","kind":"rating","label":"How was it?"}]')$q$);
reset role;
select pg_temp.login(current_setting('t.ops'));
select pg_temp.expect('ops cannot write the table directly',
  pg_temp.rows_changed($q$update public.feedback_template set sort = sort + 1$q$), 0);
select set_config('t.tpl', public.save_feedback_template(null, 'Ops test template', 'x',
  '[{"id":"q1","kind":"choice","label":"Pace?","options":["Slow","Fine"]}]', 50, true)::text, false);
select public.save_feedback_template(current_setting('t.tpl')::uuid, 'Ops test template', 'y',
  '[{"id":"q1","kind":"text","label":"Anything else?"}]', 50, false);
select pg_temp.expect('ops edits and retires a template',
  (select count(*) from public.feedback_template where id = current_setting('t.tpl')::uuid and not active and description = 'y'), 1);
select pg_temp.expect_refused('a template with an invalid choice is refused',
  $q$select public.save_feedback_template(null, 'Bad one', null, '[{"id":"q1","kind":"choice","label":"Pace?","options":["Only"]}]')$q$);
select pg_temp.expect_refused('a duplicate title is refused',
  $q$select public.save_feedback_template(null, 'course check-in', null, '[{"id":"q1","kind":"rating","label":"How was it?"}]')$q$);
reset role;
select pg_temp.expect('template saves are audited',
  (select count(*) from public.audit_event where action = 'save_feedback_template' and entity_id = current_setting('t.tpl')), 2);

-- ---- 0016 edit clash
reset role;
select pg_temp.login(current_setting('t.ops'));
select pg_temp.expect_refused('a save from a stale form is refused',
  $q$select public.assert_unchanged('template', current_setting('t.tpl')::uuid, now() - interval '1 day')$q$);
select pg_temp.expect('a save from a fresh form goes ahead',
  (select count(*) from (select public.assert_unchanged('template', current_setting('t.tpl')::uuid,
     (select updated_at from public.feedback_template where id = current_setting('t.tpl')::uuid))) x), 1);
reset role;

-- ---- 0018 placement fixes
reset role;
insert into auth.users(email) select e from (values ('student21@example.org'), ('student22@example.org'),
  ('student23@example.org'), ('partner.college@example.org')) v(e)
 where not exists (select 1 from auth.users u where u.email = v.e);
update public.profile set partner_level = 'admin' where email = 'partner.panaah@example.org';
update public.enrolment set status = 'completed'
 where student_id = (select id from public.profile where email = 'student22@example.org');

-- A student can't confirm their own offer.
select pg_temp.login('student21@example.org');
insert into public.placement_interview (student_id, company, held_on, stage, entered_by, confirmed_by, confirmed_at)
  values (app.me(), 'C18 Self Ltd', current_date, 'placed', app.me(), app.me(), now());
select pg_temp.expect('a student''s own offer is stored unconfirmed',
  (select count(*) from public.placement_interview where company = 'C18 Self Ltd' and confirmed_at is null and confirmed_by is null), 1);
reset role;

-- Partner admins log for their own students (active or completed), unconfirmed; viewers and other partners can't.
select pg_temp.login('partner.panaah@example.org');
insert into public.placement_interview (student_id, company, held_on, stage, entered_by, confirmed_at)
  values ((select id from public.profile where email = 'student21@example.org'), 'C18 Partner Ltd', current_date, 'offer', app.me(), now());
select pg_temp.expect('partner admin logs for their own student, unconfirmed',
  (select count(*) from public.placement_interview where company = 'C18 Partner Ltd' and confirmed_at is null), 1);
insert into public.placement_interview (student_id, company, held_on, stage, entered_by)
  values ((select id from public.profile where email = 'student22@example.org'), 'C18 Alumni Ltd', current_date, 'applied', app.me());
select pg_temp.expect('partner admin logs for their completed student', (select count(*) from public.placement_interview where company = 'C18 Alumni Ltd'), 1);
reset role;
select pg_temp.login('partner.college@example.org');
select pg_temp.expect_refused('another partner can''t log for a Panaah student',
  $q$insert into public.placement_interview (student_id, company, held_on, stage, entered_by)
     values ((select id from public.profile where email = 'student21@example.org'), 'X', current_date, 'applied', app.me())$q$);
reset role;
update public.profile set partner_level = 'viewer' where email = 'partner.panaah@example.org';
select pg_temp.login('partner.panaah@example.org');
select pg_temp.expect_refused('a partner viewer can''t log interviews',
  $q$insert into public.placement_interview (student_id, company, held_on, stage, entered_by)
     values ((select id from public.profile where email = 'student21@example.org'), 'X', current_date, 'applied', app.me())$q$);
reset role;
update public.profile set partner_level = 'admin' where email = 'partner.panaah@example.org';

-- Placement confirms; a teacher changing the stage clears it; a teacher can't set it.
select pg_temp.login('placement.demo@example.org');
select public.confirm_placement((select id from public.placement_interview where company = 'C18 Partner Ltd'), true);
select pg_temp.expect('placement confirms an offer',
  (select count(*) from public.placement_interview where company = 'C18 Partner Ltd' and confirmed_at is not null), 1);
insert into public.placement_interview (student_id, company, held_on, stage, entered_by)
  values ((select id from public.profile where email = 'student22@example.org'), 'C18 Placement Alumni', current_date, 'offer', app.me());
select pg_temp.expect('placement logs for an alumni student', (select count(*) from public.placement_interview where company = 'C18 Placement Alumni'), 1);
reset role;
select pg_temp.login('teacher.one@example.org');
update public.placement_interview set notes = 'joined on time' where company = 'C18 Partner Ltd';
select pg_temp.expect('a teacher''s note keeps the confirmation',
  (select count(*) from public.placement_interview where company = 'C18 Partner Ltd' and confirmed_at is not null), 1);
update public.placement_interview set stage = 'placed' where company = 'C18 Partner Ltd';
select pg_temp.expect('a teacher moving offer to placed clears the confirmation',
  (select count(*) from public.placement_interview where company = 'C18 Partner Ltd' and confirmed_at is null and confirmed_by is null), 1);
update public.placement_interview set confirmed_at = now(), confirmed_by = app.me() where company = 'C18 Partner Ltd';
select pg_temp.expect('a teacher can''t confirm',
  (select count(*) from public.placement_interview where company = 'C18 Partner Ltd' and confirmed_at is null), 1);
reset role;

-- Placed % can't pass 100%: only completed students count as placed.
select pg_temp.login('placement.demo@example.org');
select public.confirm_placement((select id from public.placement_interview where company = 'C18 Partner Ltd'), true);
reset role;
select pg_temp.login('ops.demo@example.org');
select pg_temp.expect('a placed active student isn''t counted in placed',
  (select ((public.impact_numbers()->>'placed')::int <= (public.impact_numbers()->>'completed')::int)::int), 1);
select pg_temp.expect('but is counted in placed_any',
  (select ((public.impact_numbers()->>'placed_any')::int >= 1)::int), 1);
reset role;

-- A dropped interview is timed to its last answer.
insert into public.interview_session (id, student_id, kind, attempt_no, state, started_at)
  values ('00000000-0000-4000-8000-000000000018', (select id from public.profile where email = 'student23@example.org'),
          'english', 1, 'active', now() - interval '61 minutes');
insert into public.interview_turn (session_id, seq, speaker, text, elapsed_ms, created_at) values
  ('00000000-0000-4000-8000-000000000018', 0, 'partner', 'Tell me about yourself.', 0, now() - interval '61 minutes'),
  ('00000000-0000-4000-8000-000000000018', 1, 'learner', 'I study commerce.', 60000, now() - interval '60 minutes');
select pg_temp.login('student23@example.org');
select public.start_interview('t18', 'Test', 'Hello', 's1');
reset role;
select pg_temp.expect('the dropped session ends at its last answer',
  (select count(*) from public.interview_session where id = '00000000-0000-4000-8000-000000000018'
     and state = 'abandoned' and ended_at - started_at between interval '59 seconds' and interval '2 minutes'), 1);
select pg_temp.login('student23@example.org');
select pg_temp.expect('a 1-minute dropped interview doesn''t use an attempt',
  (select used from public.interview_allowance(app.me(), 'english')), 0);
reset role;

-- ---- 0019 people, talk, feedback
reset role;
select set_config('t.d_new', (select e.student_id::text from public.enrolment e join public.profile p on p.id = e.student_id
  where e.batch_id = current_setting('t.fb_b')::uuid and e.status = 'active' and p.auth_user_id is null limit 1), false);
select set_config('t.d_new_email', (select email from public.profile where id = current_setting('t.d_new')::uuid), false);
select set_config('t.d_s_email', (select email from public.profile where id = current_setting('t.fb_s')::uuid), false);
select pg_temp.login(current_setting('t.fb_t'));
select pg_temp.expect('teacher renames a student',
  (public.update_student_identity(current_setting('t.d_new')::uuid, 'Renamed Student', current_setting('t.d_new_email')) = 'saved')::int, 1);
select pg_temp.expect('teacher fixes the email of a student who has not signed in',
  (public.update_student_identity(current_setting('t.d_new')::uuid, 'Renamed Student', 'fixed.email@example.org') = 'email_changed')::int, 1);
select pg_temp.expect_refused('teacher cannot change a signed-in student''s email',
  $q$select public.update_student_identity(current_setting('t.fb_s')::uuid, 'Student One', 'other@example.org')$q$);
select pg_temp.expect_refused('an email already in use is refused',
  $q$select public.update_student_identity(current_setting('t.d_new')::uuid, 'Renamed Student', current_setting('t.d_s_email'))$q$);
select pg_temp.expect_refused('a bad email is refused',
  $q$select public.update_student_identity(current_setting('t.d_new')::uuid, 'Renamed Student', 'not-an-email')$q$);
select pg_temp.expect('teacher cannot edit profiles directly',
  pg_temp.rows_changed($q$update public.profile set full_name = 'X' where id = current_setting('t.fb_s')::uuid$q$), 0);
reset role;
select pg_temp.login('np.viewer@example.org');
select pg_temp.expect_refused('a partner viewer cannot edit a student',
  $q$select public.update_student_identity(current_setting('t.d_new')::uuid, 'Viewer Edit', 'fixed.email@example.org')$q$);
reset role;
select pg_temp.login('stranger@example.org');
select pg_temp.expect_refused('a stranger cannot edit a student',
  $q$select public.update_student_identity(current_setting('t.d_new')::uuid, 'X', 'fixed.email@example.org')$q$);
reset role;
select pg_temp.login(current_setting('t.ops'));
select pg_temp.expect('ops changes a signed-in student''s email',
  (public.update_student_identity(current_setting('t.fb_s')::uuid, 'Student One', 'student01.new@example.org') = 'email_changed_signed_in')::int, 1);
select public.update_student_identity(current_setting('t.fb_s')::uuid, 'Student One', current_setting('t.d_s_email'));
select public.update_student_identity(current_setting('t.d_new')::uuid, 'Renamed Student', current_setting('t.d_new_email'));
select pg_temp.expect_refused('the old invite function is closed',
  $q$select public.invite_person('closed@example.org', 'Closed', 'teacher', null)$q$);
select pg_temp.expect_refused('the old update function is closed',
  $q$select public.update_person(current_setting('t.fb_s')::uuid, 'X', 'student', null, true)$q$);
reset role;
select pg_temp.expect('name and email changes are audited',
  (select count(*) from public.audit_event where action = 'update_student_identity'), 5);

-- A student reopens their own closed request; the handler hears.
select pg_temp.login('student01@example.org');
-- The app inserts and reads the new id back in one statement (insert ... returning).
do $$ declare v uuid; begin
  insert into public.support_request (student_id, topic, subject) values (app.me(), 'course', 'Reopen test') returning id into v;
  raise notice 'ok  a student opens a request and gets its id back';
end $$;
reset role;
select set_config('t.d_req', (select id::text from public.support_request where subject = 'Reopen test'), false);
select pg_temp.login(current_setting('t.ops'));
select public.support_update(current_setting('t.d_req')::uuid, 'closed');
reset role;
select pg_temp.login('student02@example.org');
select pg_temp.expect_refused('another student cannot reopen it',
  $q$select public.support_reopen(current_setting('t.d_req')::uuid)$q$);
reset role;
select pg_temp.login('student01@example.org');
select public.support_reopen(current_setting('t.d_req')::uuid);
select pg_temp.expect('the student reopened it', (select count(*) from public.support_request where id = current_setting('t.d_req')::uuid and status = 'sent'), 1);
select pg_temp.expect_refused('reopening an open request is refused',
  $q$select public.support_reopen(current_setting('t.d_req')::uuid)$q$);
reset role;
select pg_temp.expect('ops is told it was reopened',
  (select count(*) from public.notification where kind = 'support_reopened' and link = '/talk/' || current_setting('t.d_req')), 
  (select count(*) from public.profile where active and role in ('ops','super_admin')));
select pg_temp.expect('the reopen is audited', (select count(*) from public.audit_event where action = 'support_reopen'), 1);

-- Join requests reach the partner's admins and founders, not only teachers.
select pg_temp.expect('the join request reached the partner admin',
  (select count(*) from public.notification n join public.profile p on p.id = n.profile_id
    where n.kind = 'join_request' and p.email = 'np.admin@example.org'), 1);
select pg_temp.expect('the join request reached the founders',
  (select count(*) from public.notification n join public.profile p on p.id = n.profile_id
    where n.kind = 'join_request' and p.role = 'super_admin' and n.title like 'Joiner Kumar%'),
  (select count(*) from public.profile where role = 'super_admin' and active));

-- The end-of-course form is only for students who completed the batch.
select pg_temp.login(current_setting('t.ops'));
insert into public.feedback_form (batch_id, title, questions)
values (current_setting('t.fb_b')::uuid, 'End of course feedback', '[{"id":"q1","kind":"rating","label":"How was it?"}]');
reset role;
select set_config('t.d_eoc', (select id::text from public.feedback_form where title = 'End of course feedback' and batch_id = current_setting('t.fb_b')::uuid limit 1), false);
select pg_temp.login('student01@example.org');
select pg_temp.expect('an active student does not see the end-of-course form',
  (select count(*) from public.feedback_form where title = 'End of course feedback'), 0);
select pg_temp.expect_refused('an active student cannot answer it',
  $q$insert into public.feedback_response (form_id, student_id, answers) values (current_setting('t.d_eoc')::uuid, app.me(), '{"q1":5}')$q$);
reset role;
select pg_temp.login('student02@example.org');
select pg_temp.expect('a completed student sees their end-of-course form',
  ((select count(*) from public.feedback_form where title = 'End of course feedback') >= 1)::int, 1);
select pg_temp.expect('a completed student no longer sees the batch''s other forms',
  (select count(*) from public.feedback_form where title <> 'End of course feedback'), 0);
reset role;

-- Adding a student who is already in another batch names that batch.
select pg_temp.login(current_setting('t.ops'));
do $$ begin
  perform public.add_student_to_batch((select id from public.batch where id <> current_setting('t.fb_b')::uuid and not archived limit 1),
    current_setting('t.d_s_email'), 'Student One', '{}');
  raise exception 'FAIL duplicate add was allowed';
exception when others then
  if sqlerrm not like '%already in "%' then raise exception 'FAIL duplicate message: %', sqlerrm; end if;
  raise notice 'ok  adding a student from another batch names that batch';
end $$;
reset role;

-- ---- 0020 class times
-- Changing an existing batch's class days or times alerts its students; saving the same times doesn't.
select pg_temp.login(current_setting('t.ops'));
select set_config('t.ct_b', (select b.id::text from public.batch b join public.enrolment e on e.batch_id = b.id and e.status = 'active'
  where not b.archived group by b.id order by count(*) desc limit 1), false);
create temp table t_ct as select b.* from public.batch b where b.id = current_setting('t.ct_b')::uuid;
reset role;
select pg_temp.login(current_setting('t.ops'));
select public.save_batch(b.id, b.partner_id, b.programme_id, b.name, b.starts_on, b.ends_on, b.plan_cadence, null,
  '[{"weekday":1,"start":"10:00","end":"12:00"}]'::jsonb, null) from t_ct b;
reset role;
select set_config('t.ct_n', (select count(*)::text from public.notification where kind = 'batch_times'), false);
select pg_temp.login(current_setting('t.ops'));
select public.save_batch(b.id, b.partner_id, b.programme_id, b.name, b.starts_on, b.ends_on, b.plan_cadence, null,
  '[{"weekday":1,"start":"10:00","end":"12:00"}]'::jsonb, null) from t_ct b;
reset role;
select pg_temp.expect('saving the same class times sends no alert',
  (select count(*) from public.notification where kind = 'batch_times') - current_setting('t.ct_n')::int, 0);
select pg_temp.login(current_setting('t.ops'));
select public.save_batch(b.id, b.partner_id, b.programme_id, b.name, b.starts_on, b.ends_on, b.plan_cadence, null,
  '[{"weekday":3,"start":"14:00","end":"16:00"}]'::jsonb, null) from t_ct b;
reset role;
select pg_temp.expect('changing class times alerts every active student',
  ((select count(*) from public.notification where kind = 'batch_times') - current_setting('t.ct_n')::int
    = (select count(*) from public.enrolment where batch_id = current_setting('t.ct_b')::uuid and status = 'active'))::int, 1);
reset role;

-- ---- 0021 contact access
-- A partner's sign-in people are contacts with portal access; the list shows access and sign-in.
select set_config('t.ca_p', (select partner_id::text from public.profile where email = 'partner.panaah@example.org'), false);
select pg_temp.login('partner.panaah@example.org');
select set_config('t.ca_v', public.save_contact(null, current_setting('t.ca_p')::uuid, 'Meera Viewer', 'Principal',
  null, 'meera.contact@example.org', false, null, null, null, null, null, 'viewer')::text, false);
reset role;
select pg_temp.expect('giving a contact viewer access creates a partner viewer sign-in',
  (select count(*) from public.profile p join public.partner_contact c on c.profile_id = p.id
    where c.id = current_setting('t.ca_v')::uuid and p.role = 'partner' and p.partner_level = 'viewer' and p.active
      and p.partner_id = current_setting('t.ca_p')::uuid), 1);
select pg_temp.login('partner.panaah@example.org');
select pg_temp.expect('the contact list shows viewer access, not signed in yet',
  (select count(*) from public.partner_contacts(current_setting('t.ca_p')::uuid)
    where id = current_setting('t.ca_v')::uuid and access = 'viewer' and not signed_in), 1);
select set_config('t.ca_n', public.save_partner_contact(null, current_setting('t.ca_p')::uuid, 'No Email', null,
  '9876543210', null, false, null, null, null, null, null)::text, false);
select pg_temp.expect_refused('access without an email', $$select public.set_contact_access(current_setting('t.ca_n')::uuid, 'viewer')$$);
select set_config('t.ca_t', public.save_partner_contact(null, current_setting('t.ca_p')::uuid, 'Teacher Email', null,
  null, 'teacher.one@example.org', false, null, null, null, null, null)::text, false);
select pg_temp.expect_refused('access for an email that belongs to a teacher', $$select public.set_contact_access(current_setting('t.ca_t')::uuid, 'admin')$$);
select set_config('t.ca_me', public.save_contact(null, current_setting('t.ca_p')::uuid, 'Panaah Admin', null,
  null, 'partner.panaah@example.org', false, null, null, null, null, null, 'admin')::text, false);
reset role;
select pg_temp.expect('a contact with an existing partner user''s email is linked, not duplicated',
  (select count(*) from public.profile where lower(email) = 'partner.panaah@example.org'), 1);
select pg_temp.login('partner.panaah@example.org');
select pg_temp.expect('the linked contact shows admin and signed in',
  (select count(*) from public.partner_contacts(current_setting('t.ca_p')::uuid)
    where id = current_setting('t.ca_me')::uuid and access = 'admin' and signed_in), 1);
select pg_temp.expect_refused('a partner admin taking away their own access', $$select public.set_contact_access(current_setting('t.ca_me')::uuid, null)$$);
reset role;
select pg_temp.login(current_setting('t.ops'));
select pg_temp.expect_refused('taking access from the last partner admin', $$select public.set_contact_access(current_setting('t.ca_me')::uuid, null)$$);
reset role;
select pg_temp.login('partner.college@example.org');
select pg_temp.expect('another partner sees none of these contacts',
  (select count(*) from public.partner_contacts(current_setting('t.ca_p')::uuid)), 0);
select pg_temp.expect_refused('another partner changing access', $$select public.set_contact_access(current_setting('t.ca_v')::uuid, 'admin')$$);
reset role;
select pg_temp.login('partner.panaah@example.org');
select public.save_contact(current_setting('t.ca_v')::uuid, current_setting('t.ca_p')::uuid, 'Meera Viewer', 'Principal',
  null, 'meera.contact@example.org', false, null, null, null, null, null, 'none');
reset role;
select pg_temp.expect('setting no access switches the sign-in off',
  (select count(*) from public.profile where lower(email) = 'meera.contact@example.org' and active), 0);
select pg_temp.login('partner.panaah@example.org');
select public.set_contact_access(current_setting('t.ca_v')::uuid, 'viewer');
select public.remove_partner_contact(current_setting('t.ca_v')::uuid);
reset role;
select pg_temp.expect('removing a contact takes away their sign-in',
  (select count(*) from public.profile where lower(email) = 'meera.contact@example.org' and active), 0);
select pg_temp.expect('access changes are audited',
  (select (count(*) >= 3)::int from public.audit_event where action = 'set_contact_access'), 1);

-- ---- 0023 my profile
reset role;
select pg_temp.login('teacher.one@example.org');
select public.save_my_profile('98765 43210', 'MCA', 'Lane 1', 'Pune', 'Maharashtra', '411001');
reset role;
select pg_temp.expect('a teacher updates their own phone, qualification and address',
  (select count(*) from public.staff_detail d join public.profile p on p.id = d.profile_id
    where p.email = 'teacher.one@example.org' and d.phone = '+919876543210' and d.qualification = 'MCA' and d.pin = '411001'), 1);
select pg_temp.expect('my profile changes are audited',
  (select (count(*) >= 1)::int from public.audit_event where action = 'save_my_profile'), 1);
select pg_temp.login('teacher.one@example.org');
select pg_temp.expect_refused('a bad PIN code', $$select public.save_my_profile(null, null, null, null, null, '12')$$);
reset role;
select pg_temp.login('placement.demo@example.org');
select public.save_my_profile('9876500000', 'should be ignored', null, 'Mumbai', null, null);
reset role;
select pg_temp.expect('only teachers keep a qualification',
  (select count(*) from public.staff_detail d join public.profile p on p.id = d.profile_id
    where p.email = 'placement.demo@example.org' and d.qualification is null and d.city = 'Mumbai'), 1);
select pg_temp.login('student01@example.org');
select pg_temp.expect_refused('a student using the staff profile save', $$select public.save_my_profile('9876543210', null, null, null, null, null)$$);
reset role;

-- ---- 0022 details links
reset role;
select set_config('t.dl_p', (select id::text from public.partner_org where name = 'Panaah'), false);
select set_config('t.dl_c', (select id::text from public.partner_org where name = 'Sample Arts and Science College'), false);
select set_config('t.dl_b', (select e.batch_id::text from public.enrolment e join public.profile p on p.id = e.student_id
  where p.email = 'student01@example.org' and e.status = 'active' limit 1), false);
select set_config('t.dl_g', (select programme_id::text from public.batch where id = current_setting('t.dl_b')::uuid), false);
select pg_temp.login('partner.panaah@example.org');
select public.set_partner_links(current_setting('t.dl_p')::uuid, 'An NGO for young people', 'https://example.org',
  'https://maps.app.goo.gl/abc123');
reset role;
select pg_temp.expect('a partner admin sets their own about, website and Maps link',
  (select count(*) from public.partner_org where id = current_setting('t.dl_p')::uuid
     and about = 'An NGO for young people' and website = 'https://example.org' and maps_link = 'https://maps.app.goo.gl/abc123'), 1);
select pg_temp.login('partner.panaah@example.org');
select pg_temp.expect_refused('a partner admin editing another partner''s links',
  $$select public.set_partner_links(current_setting('t.dl_c')::uuid, 'x', null, null)$$);
select pg_temp.expect_refused('a Maps link that is not Google Maps',
  $$select public.set_partner_links(current_setting('t.dl_p')::uuid, null, null, 'https://example.org/map')$$);
select pg_temp.expect_refused('a website that is not https',
  $$select public.set_partner_links(current_setting('t.dl_p')::uuid, null, 'http://example.org', null)$$);
select public.set_partner_links(current_setting('t.dl_p')::uuid, null, null, 'https://www.google.com/maps/place/Pune');
reset role;
select pg_temp.login(current_setting('t.ops'));
select public.set_batch_location(current_setting('t.dl_b')::uuid, 'Room 4, Panaah Centre, Pune', 'https://maps.google.com/?q=Pune');
reset role;
select pg_temp.expect('google.com/maps links are accepted and the batch location is saved',
  (select count(*) from public.batch where id = current_setting('t.dl_b')::uuid and location = 'Room 4, Panaah Centre, Pune'), 1);
select pg_temp.login(current_setting('t.ops'));
select public.set_programme_about(current_setting('t.dl_g')::uuid, 'Learn to read and present data.', 'https://example.org/course');
reset role;
select pg_temp.login('student01@example.org');
select pg_temp.expect('a student reads their batch location and programme about',
  (select count(*) from public.batch b join public.programme g on g.id = b.programme_id
    where b.id = current_setting('t.dl_b')::uuid and b.location is not null and g.about is not null), 1);
select pg_temp.expect_refused('a student setting a batch location',
  $$select public.set_batch_location(current_setting('t.dl_b')::uuid, 'x', null)$$);
select pg_temp.expect_refused('a student setting a programme about',
  $$select public.set_programme_about(current_setting('t.dl_g')::uuid, 'x', null)$$);
reset role;
select pg_temp.login('partner.panaah@example.org');
select pg_temp.expect_refused('a partner setting a programme about',
  $$select public.set_programme_about(current_setting('t.dl_g')::uuid, 'x', null)$$);
reset role;
select pg_temp.expect('link changes are audited',
  (select (count(*) >= 3)::int from public.audit_event where action in ('set_partner_links','set_batch_location','set_programme_about')), 1);

-- ---- 0025 rupee budget
select pg_temp.expect('rupee budget accepted', (app.check_setting('ai.monthly_cap_inr', '2150'::jsonb) is null)::int, 1);
select pg_temp.expect('negative rupee budget refused', (app.check_setting('ai.monthly_cap_inr', '-1'::jsonb) is not null)::int, 1);
select pg_temp.expect('exchange rate accepted', (app.check_setting('ai.inr_per_usd', '86'::jsonb) is null)::int, 1);
select pg_temp.expect('silly exchange rate refused', (app.check_setting('ai.inr_per_usd', '5'::jsonb) is not null)::int, 1);

-- ---- 0026 longer technical notes
select pg_temp.expect('notes limit is 20000', (select count(*) from pg_constraint where conname = 'interview_session_notes_check' and pg_get_constraintdef(oid) like '%20000%'), 1);

-- ---- 0027 own Maps link
select pg_temp.expect('set_staff_maps allows self', (select count(*) from pg_proc where proname = 'set_staff_maps' and prosrc like '%p.id = app.me()%'), 1);

-- ---- 0028 Classroom sync
reset role;
insert into private.google_grant (profile_id, google_email, refresh_token, scopes)
  select id, 'teacher.one@example.org', 'test-token', 'x' from public.profile where email = 'teacher.one@example.org';
insert into public.classroom_sync (batch_id, connected_by, google_email, course_id, course_name)
  select b.id, p.id, 'teacher.one@example.org', '123456789', 'Test class'
  from public.batch b, public.profile p where b.name = 'Panaah Data Analytics 2026-27' and p.email = 'teacher.one@example.org';
insert into public.classroom_unmatched (batch_id, email, name)
  select id, 'someone@school.org', 'Someone' from public.batch where name = 'Panaah Data Analytics 2026-27';

select pg_temp.login('teacher.one@example.org');
select pg_temp.expect_refused('teacher cannot read Google tokens', 'select * from private.google_grant');
select pg_temp.expect('teacher sees their batch''s Classroom link', (select count(*) from public.classroom_sync), 1);
select pg_temp.expect('teacher sees the needs-linking list', (select count(*) from public.classroom_unmatched), 1);
select pg_temp.expect('teacher may manage Classroom for their batch',
  (select public.can_manage_classroom(id)::int from public.batch where name = 'Panaah Data Analytics 2026-27'), 1);
select pg_temp.expect_refused('teacher cannot change the Classroom link directly', 'update public.classroom_sync set course_id = ''999999999''');
reset role;

select pg_temp.login('student01@example.org');
select pg_temp.expect_refused('student cannot read Google tokens', 'select * from private.google_grant');
select pg_temp.expect('student sees no Classroom link', (select count(*) from public.classroom_sync), 0);
select pg_temp.expect('student sees no needs-linking list', (select count(*) from public.classroom_unmatched), 0);
reset role;

select pg_temp.login('placement.demo@example.org');
select pg_temp.expect('placement may not manage Classroom',
  (select public.can_manage_classroom(id)::int from public.batch where name = 'Panaah Data Analytics 2026-27'), 0);
reset role;
select pg_temp.login('teacher.one@example.org');
select pg_temp.expect_refused('teacher cannot call the token reader', 'select * from public.classroom_get_grant(app.me())');
reset role;

-- ---- 0029 Classroom topics and materials
reset role;
insert into public.classroom_topic (batch_id, external_id, name, position)
  select e.batch_id, 't1', 'Excel', 0 from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student01@example.org' limit 1;
insert into public.classroom_material (batch_id, external_id, title, topic_id, link)
  select e.batch_id, 'm1', 'Week 1 slides', 't1', 'https://classroom.google.com/x' from public.enrolment e join public.profile p on p.id = e.student_id where p.email = 'student01@example.org' limit 1;
select pg_temp.login('student01@example.org');
select pg_temp.expect('student of the batch sees its topics', (select count(*) from public.classroom_topic), 1);
select pg_temp.expect('student of the batch sees its materials', (select count(*) from public.classroom_material), 1);
select pg_temp.expect_refused('student cannot add a material', 'insert into public.classroom_material (batch_id, external_id, title) select batch_id, ''m2'', ''x'' from public.classroom_material limit 1');
reset role;
select pg_temp.login('stranger@example.org');
select pg_temp.expect('a stranger sees no topics', (select count(*) from public.classroom_topic), 0);
reset role;

-- ---- 0032 Student resumes
reset role;
select pg_temp.login('student01@example.org');
select public.set_my_resume(app.me()::text || '/00000000-0000-0000-0000-000000000001.pdf', 'My CV.pdf', 'application/pdf', 12345);
select pg_temp.expect('student sees their own resume', (select count(*) from public.student_resume), 1);
select pg_temp.expect('replacing returns the old file', (select (public.set_my_resume(app.me()::text || '/00000000-0000-0000-0000-000000000002.pdf', 'My CV v2.pdf', 'application/pdf', 2345) like '%0001.pdf')::int), 1);
select pg_temp.expect_refused('student cannot record a file in someone else''s folder',
  'select public.set_my_resume(''00000000-0000-0000-0000-0000000000ff/00000000-0000-0000-0000-000000000003.pdf'', ''x.pdf'', ''application/pdf'', 10)');
select pg_temp.expect_refused('student cannot write the table directly',
  'insert into public.student_resume (profile_id, path, file_name, mime_type, size_bytes) values (app.me(), ''x'', ''x'', ''application/pdf'', 1)');
reset role;
select pg_temp.login((select t.email from public.batch_teacher bt join public.profile t on t.id = bt.teacher_id
  join public.enrolment e on e.batch_id = bt.batch_id join public.profile s on s.id = e.student_id
  where s.email = 'student01@example.org' limit 1));
select pg_temp.expect('the student''s teacher can see the resume', (select count(*) from public.student_resume), 1);
select pg_temp.expect_refused('a teacher cannot upload a resume', 'select public.set_my_resume(''x'', ''x'', ''application/pdf'', 1)');
reset role;
select pg_temp.login('placement.demo@example.org');
select pg_temp.expect('placement can see the resume', (select count(*) from public.student_resume), 1);
reset role;
select pg_temp.login('student02@example.org');
select pg_temp.expect('another student cannot see it', (select count(*) from public.student_resume), 0);
reset role;
select pg_temp.login('stranger@example.org');
select pg_temp.expect('a stranger cannot see it', (select count(*) from public.student_resume), 0);
reset role;
select pg_temp.login('student01@example.org');
select pg_temp.expect('removing returns the file to delete', (select (public.remove_my_resume() like '%0002.pdf')::int), 1);
select pg_temp.expect('the resume is gone', (select count(*) from public.student_resume), 0);
reset role;

-- ---- 0034 Reminders
reset role;
create temp table t_b as
  select e.batch_id from public.enrolment e join public.profile p on p.id = e.student_id
   where p.email = 'student01@example.org' and e.status = 'active' limit 1;
grant select on t_b to public;
update public.batch set starts_on = current_date - 30, ends_on = current_date + 30, archived = false where id = (select batch_id from t_b);
delete from public.plan_break where current_date + 1 >= starts_on and current_date - 1 <= ends_on;
-- A class starting in exactly the reminder lead time (60 minutes) from now, India time.
insert into public.batch_class_slot (batch_id, weekday, start_time, end_time)
select (select batch_id from t_b), extract(isodow from x.t)::int, date_trunc('minute', x.t)::time,
       least(date_trunc('minute', x.t)::time + interval '1 hour', time '23:59')
  from (select (now() at time zone 'Asia/Kolkata') + interval '60 minutes' as t) x
 where date_trunc('minute', x.t)::time < time '23:00';
select app.send_class_reminders();
select pg_temp.expect('class reminder reaches the student',
  (select case when date_trunc('minute', (now() at time zone 'Asia/Kolkata') + interval '60 minutes')::time >= time '23:00' then 1
     else (select count(*) from public.notification n join public.profile p on p.id = n.profile_id
       where p.email = 'student01@example.org' and n.kind = 'class_reminder')::int end), 1);
select pg_temp.expect('the class reminder is not sent twice', (select app.send_class_reminders()), 0);
select pg_temp.expect('the batch''s teacher also gets it',
  case when (select count(*) from public.notification n join public.batch_teacher bt on bt.teacher_id = n.profile_id
    where bt.batch_id = (select batch_id from t_b) and n.kind = 'class_reminder') >= 1 or
  (select count(*) from public.batch_teacher where batch_id = (select batch_id from t_b)) = 0 or
  date_trunc('minute', (now() at time zone 'Asia/Kolkata') + interval '60 minutes')::time >= time '23:00' then 1 else 0 end, 1);

-- Assignment due tomorrow (India time), not handed in: one reminder, sent once.
insert into public.coursework (id, batch_id, source, external_id, title, due_at)
values ('00000000-0000-0000-0000-00000000c034', (select batch_id from t_b), 'sample', 'r34', 'Reminder test assignment',
        ((now() at time zone 'Asia/Kolkata')::date + 1 + time '18:00') at time zone 'Asia/Kolkata');
insert into public.submission (coursework_id, student_id, state)
select '00000000-0000-0000-0000-00000000c034', id, 'assigned' from public.profile where email = 'student01@example.org';
select app.send_due_reminders();
select pg_temp.expect('due-tomorrow reminder sent', (select count(*) from public.notification
  where kind = 'due_soon' and link = '/student#cw-00000000-0000-0000-0000-00000000c034'), 1);
select app.send_due_reminders();
select pg_temp.expect('due reminder not repeated', (select count(*) from public.notification
  where kind = 'due_soon' and link = '/student#cw-00000000-0000-0000-0000-00000000c034'), 1);
update public.app_setting set value = '0'::jsonb where key = 'reminder.assignment_days_before';
update public.notification set kind = 'x' where kind = 'due_soon' and link = '/student#cw-00000000-0000-0000-0000-00000000c034';
select pg_temp.expect('0 days turns early reminders off', (select app.send_due_reminders()), 0);
update public.app_setting set value = '1'::jsonb where key = 'reminder.assignment_days_before';

-- Remind now: the batch's teacher can; a student can't; not twice within an hour.
select pg_temp.login('student01@example.org');
select pg_temp.expect_refused('a student cannot send reminders', 'select public.remind_assignment_now(''00000000-0000-0000-0000-00000000c034'')');
reset role;
select pg_temp.login((select t.email from public.batch_teacher bt join public.profile t on t.id = bt.teacher_id
  where bt.batch_id = (select batch_id from t_b) limit 1));
select pg_temp.expect('teacher reminds students who have not handed in', (select public.remind_assignment_now('00000000-0000-0000-0000-00000000c034')), 1);
select pg_temp.expect_refused('not twice within an hour', 'select public.remind_assignment_now(''00000000-0000-0000-0000-00000000c034'')');
reset role;
select pg_temp.login('stranger@example.org');
select pg_temp.expect('a stranger cannot send reminders (permission, not the hourly limit)', (select count(*) from public.coursework where id = '00000000-0000-0000-0000-00000000c034' and coalesce(app.can_edit_batch(batch_id), false)), 0);
select pg_temp.expect_refused('a stranger cannot send reminders', 'select public.remind_assignment_now(''00000000-0000-0000-0000-00000000c034'')');
reset role;

-- Phone sign-ups and channel choices are private to their owner.
select pg_temp.login('student01@example.org');
select public.save_push_subscription('https://push.example.org/abc', repeat('k', 40), repeat('a', 16), 'test');
select public.set_notification_pref(true, false);
select pg_temp.expect('student sees their own phone sign-up', (select count(*) from public.push_subscription), 1);
select pg_temp.expect('student sees their own choices', (select count(*) from public.notification_pref where not email), 1);
select pg_temp.expect_refused('student cannot write sign-ups directly',
  'insert into public.push_subscription (profile_id, endpoint, p256dh, auth) values (app.me(), ''https://x.example.org'', repeat(''k'',40), repeat(''a'',16))');
reset role;
select pg_temp.login('student02@example.org');
select pg_temp.expect('another student cannot see it', (select count(*) from public.push_subscription), 0);
select public.remove_push_subscription('https://push.example.org/abc');
reset role;
select pg_temp.expect('someone else cannot remove it', (select count(*) from public.push_subscription where endpoint = 'https://push.example.org/abc'), 1);
select pg_temp.expect('a setting out of range is refused', (select (app.check_setting('reminder.class_minutes_before', '5000') is not null)::int), 1);
select pg_temp.expect('class lead time accepts 60', (select (app.check_setting('reminder.class_minutes_before', '60') is null)::int), 1);
reset role;

-- ---- 0034b Delivery claim: signed-in people can't take or mark deliveries.
select pg_temp.login('ops.demo@example.org');
select pg_temp.expect_refused('ops cannot claim deliveries', 'select * from public.claim_deliveries(10)');
select pg_temp.expect_refused('ops cannot mark deliveries', 'select public.mark_delivered(array[]::uuid[], array[]::uuid[])');
reset role;
insert into public.notification (profile_id, kind, title) select id, 'test_claim', 'Claim test' from public.profile where email = 'student01@example.org';
select pg_temp.expect('the sender claims a waiting alert once', (select count(*) from public.claim_deliveries(500) where kind = 'test_claim'), 1);
select pg_temp.expect('a second claim gets nothing', (select count(*) from public.claim_deliveries(500) where kind = 'test_claim'), 0);

-- ---- 0035 Tutor translations
reset role;
insert into public.tutor_message (id, student_id, question, answer)
select '00000000-0000-0000-0000-00000000a035', id, 'What is a mean?', 'The mean is the average.' from public.profile where email = 'student01@example.org';
select pg_temp.login('student01@example.org');
select public.save_tutor_translation('00000000-0000-0000-0000-00000000a035', 'hi', 'माध्य औसत होता है।');
select pg_temp.expect('student keeps a Hindi translation', (select count(*) from public.tutor_message where translations ? 'hi'), 1);
select pg_temp.expect_refused('only Hindi or Marathi', 'select public.save_tutor_translation(''00000000-0000-0000-0000-00000000a035'', ''fr'', ''x'')');
reset role;
select pg_temp.login('student02@example.org');
select pg_temp.expect_refused('another student cannot write it', 'select public.save_tutor_translation(''00000000-0000-0000-0000-00000000a035'', ''mr'', ''x'')');
reset role;
select pg_temp.expect('the other student changed nothing', (select count(*) from public.tutor_message where id = '00000000-0000-0000-0000-00000000a035' and translations ? 'mr'), 0);

-- ---- 0036 Tutor distress alert
reset role;
select pg_temp.login('student01@example.org');
insert into public.tutor_message (student_id, question, answer, flagged)
select id, 'I feel hopeless', 'Please call Tele-MANAS on 14416.', true from public.profile where email = 'student01@example.org';
insert into public.tutor_message (student_id, question, answer)
select id, 'What is a median?', 'The middle value.' from public.profile where email = 'student01@example.org';
reset role;
select pg_temp.expect('ops gets one urgent alert for the flagged message',
  (select count(*) from public.notification n join public.profile p on p.id = n.profile_id
   where p.email = 'ops.demo@example.org' and n.kind = 'support_urgent' and n.title like 'Urgent: a student may need help now%'
     and n.body like '%AI tutor%'), 1);
select pg_temp.expect('the alert never carries the question',
  (select count(*) from public.notification where kind = 'support_urgent' and body like '%hopeless%'), 0);
select pg_temp.login('ops.demo@example.org');
select pg_temp.expect('ops still cannot read the question', (select count(*) from public.tutor_message where question = 'I feel hopeless'), 0);
reset role;

-- ---- 0037 Sample data marker
reset role;
select pg_temp.expect('test people are marked sample automatically',
  (select count(*) from public.profile where email = 'student01@example.org' and is_sample), 1);
select pg_temp.expect('a real address is not sample',
  (select count(*) from public.profile where email like '%@example.org' and not is_sample), 0);
insert into public.partner_org (name, kind, is_sample) values ('Sample Test Partner', 'nonprofit', true);
insert into public.batch (partner_id, programme_id, name, starts_on, ends_on, plan_cadence)
select (select id from public.partner_org where name = 'Sample Test Partner'), (select id from public.programme limit 1),
       'Sample Test Batch', current_date, current_date + 30, 'weekly';
select pg_temp.expect('a batch under a sample partner is sample', (select count(*) from public.batch where name = 'Sample Test Batch' and is_sample), 1);
select pg_temp.login('ops.demo@example.org');
select pg_temp.expect('impact numbers count sample batches by default', (select ((public.impact_numbers()->>'enrolled')::int > 0)::int), 1);
select pg_temp.expect('real-only impact numbers leave them out',
  (select ((public.impact_numbers(null, true)->>'enrolled')::int
         = (select count(distinct e.student_id) from public.enrolment e join public.batch b on b.id = e.batch_id
             where e.status <> 'pending' and not b.is_sample))::int), 1);
reset role;

-- ---- 0039 View as student (founders only, logged)
reset role;
select pg_temp.login('ops.demo@example.org');
select pg_temp.expect_refused('ops cannot view the app as a student',
  $q$select public.log_view_as((select id from public.profile where email = 'student01@example.org'), true)$q$);
reset role;
select pg_temp.login('student01@example.org');
select pg_temp.expect_refused('a student cannot view as another student',
  $q$select public.log_view_as((select id from public.profile where email = 'student01@example.org'), true)$q$);
reset role;

-- ---- 0040 Classroom teachers
reset role;
insert into public.classroom_teacher (batch_id, email, name)
select e.batch_id, 'teacher.one@example.org', 'Teacher One' from public.enrolment e
  join public.profile s on s.id = e.student_id where s.email = 'student01@example.org' limit 1;
insert into public.classroom_teacher (batch_id, email, name)
select e.batch_id, 'classroom.only@example.org', 'Classroom Only' from public.enrolment e
  join public.profile s on s.id = e.student_id where s.email = 'student01@example.org' limit 1;
select pg_temp.login('ops.demo@example.org');
select pg_temp.expect('ops sees both Classroom teachers',
  (select count(*) from public.classroom_teacher_status((select e.batch_id from public.enrolment e join public.profile s on s.id = e.student_id where s.email = 'student01@example.org' limit 1))), 2);
select pg_temp.expect('a new Classroom teacher is marked new',
  (select count(*) from public.classroom_teacher_status((select e.batch_id from public.enrolment e join public.profile s on s.id = e.student_id where s.email = 'student01@example.org' limit 1)) where email = 'classroom.only@example.org' and status = 'new'), 1);
reset role;
select pg_temp.login('student01@example.org');
select pg_temp.expect('a student sees no Classroom teachers list',
  (select count(*) from public.classroom_teacher_status((select e.batch_id from public.enrolment e join public.profile s on s.id = e.student_id where s.email = 'student01@example.org' limit 1))), 0);
select pg_temp.expect('a student cannot read the Classroom teachers table', (select count(*) from public.classroom_teacher), 0);
reset role;

-- ---- 0041 Several programmes per batch
reset role;
select pg_temp.expect('every batch lists its main programme',
  (select count(*) from public.batch b where not exists (select 1 from public.batch_programme bp where bp.batch_id = b.id and bp.programme_id = b.programme_id)), 0);
create temp table t_bp as
  select e.batch_id as b, (select programme_id from public.batch where id = e.batch_id) as main,
         (select id from public.programme p where p.id <> (select programme_id from public.batch where id = e.batch_id) order by code limit 1) as extra
    from public.enrolment e join public.profile s on s.id = e.student_id where s.email = 'student01@example.org' limit 1;
grant select on t_bp to authenticated;
select pg_temp.login('ops.demo@example.org');
select public.set_batch_programmes((select b from t_bp), array[(select extra from t_bp), (select main from t_bp)]);
select pg_temp.expect('ops gives a batch two programmes',
  (select count(*) from public.batch_programme where batch_id = (select b from t_bp)), 2);
select pg_temp.expect('the first one becomes the main programme',
  (select count(*) from public.batch where id = (select b from t_bp) and programme_id = (select extra from t_bp)), 1);
reset role;
select pg_temp.login('student01@example.org');
select pg_temp.expect('a student sees both programmes of their batch',
  (select count(*) from public.batch_programme where batch_id = (select b from t_bp)), 2);
select pg_temp.expect_refused('a student cannot change programmes',
  $q$select public.set_batch_programmes((select b from t_bp), array[(select main from t_bp)])$q$);
reset role;
select pg_temp.login('ops.demo@example.org');
select pg_temp.expect_refused('a batch needs at least one programme',
  $q$select public.set_batch_programmes((select b from t_bp), array[]::uuid[])$q$);
select public.set_batch_programmes((select b from t_bp), array[(select main from t_bp)]);
select pg_temp.expect('back to one programme',
  (select count(*) from public.batch_programme where batch_id = (select b from t_bp)), 1);
reset role;

-- ---- 0042 Edit and remove announcements
reset role;
create temp table t_ann as select id from public.announcement where title = 'Class moved to room 4' limit 1;
grant select on t_ann to authenticated;
select pg_temp.login('np.viewer@example.org');
select pg_temp.expect_refused('a partner viewer cannot edit an announcement',
  $q$select public.edit_announcement((select id from t_ann), 'Changed', null, false)$q$);
select pg_temp.expect_refused('a partner viewer cannot remove an announcement',
  $q$select public.remove_announcement((select id from t_ann))$q$);
reset role;
select pg_temp.login('np.admin@example.org');
select public.edit_announcement((select id from t_ann), 'Class moved to room 5', 'From Tuesday.', false);
select pg_temp.expect('the poster edits the announcement',
  (select count(*) from public.announcement where id = (select id from t_ann) and title = 'Class moved to room 5' and edited_at is not null), 1);
select public.remove_announcement((select id from t_ann));
select pg_temp.expect('a removed announcement is no longer shown',
  (select count(*) from public.announcement where id = (select id from t_ann)), 0);
reset role;
select pg_temp.expect('the removal is kept in the audit trail',
  (select count(*) from public.audit_event where action = 'remove_announcement'), 1);

-- ---- 0043 AI problem alerts
reset role;
select pg_temp.expect('no AI alert exists yet', (select count(*) from public.notification where kind = 'ai_credit'), 0);
select pg_temp.login('student01@example.org');
select pg_temp.expect_refused('only the two known AI problems can be reported', $q$select public.report_ai_problem('anything else')$q$);
select public.report_ai_problem('ai_credit');
reset role;
select pg_temp.expect('a failed AI call alerts founders and ops',
  (select count(*) from public.notification n join public.profile p on p.id = n.profile_id
    where n.kind = 'ai_credit' and p.role in ('super_admin', 'ops')), (select count(*) from public.profile where role in ('super_admin', 'ops') and active));
select pg_temp.expect('nobody else is alerted',
  (select count(*) from public.notification n join public.profile p on p.id = n.profile_id
    where n.kind = 'ai_credit' and p.role not in ('super_admin', 'ops')), 0);
select pg_temp.login('teacher.one@example.org');
select pg_temp.expect('a second failure within 12 hours does not alert again', (select public.report_ai_problem('ai_credit')), 0);
reset role;

-- ---- 0044 AI credit estimate and low-credit alert
reset role;
delete from public.notification where kind = 'ai_credit_low';
select pg_temp.login('student01@example.org');
select pg_temp.expect('no balance recorded: a student cannot raise a low-credit alert', (select public.report_ai_problem('ai_credit_low')), 0);
select pg_temp.expect('a student cannot read the credit status', (select public.ai_credit_status() is null)::int, 1);
reset role;
insert into public.app_setting(key, value, updated_at) values ('ai.credit_balance_inr', '100'::jsonb, now())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
select pg_temp.login('student01@example.org');
select public.report_ai_problem('ai_credit_low');
reset role;
select pg_temp.expect('a balance below the warning line alerts founders and ops',
  (select count(*) from public.notification n join public.profile p on p.id = n.profile_id
    where n.kind = 'ai_credit_low' and p.role in ('super_admin', 'ops')), (select count(*) from public.profile where role in ('super_admin', 'ops') and active));
delete from public.notification where kind = 'ai_credit_low';
update public.app_setting set value = '100000'::jsonb, updated_at = now() where key = 'ai.credit_balance_inr';
select pg_temp.login('student01@example.org');
select pg_temp.expect('a healthy balance raises no alert', (select public.report_ai_problem('ai_credit_low')), 0);
reset role;
select pg_temp.login('founder@example.org');
select pg_temp.expect('a super admin reads the estimate', (select (public.ai_credit_status() ->> 'left')::numeric > 90000)::int, 1);
reset role;
delete from public.app_setting where key = 'ai.credit_balance_inr';
