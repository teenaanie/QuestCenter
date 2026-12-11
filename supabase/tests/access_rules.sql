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
  $q$select public.invite_person('boss@example.org', 'Boss', 'super_admin', null)$q$);
select pg_temp.expect_refused('ops cannot invite ops',
  $q$select public.invite_person('ops2@example.org', 'Ops Two', 'ops', null)$q$);
select public.invite_person('New.Teacher@example.org', 'New Teacher', 'teacher', null);
select pg_temp.expect('invited email stored lower case', (select count(*) from public.profile where email = 'new.teacher@example.org'), 1);
select pg_temp.expect_refused('duplicate email refused',
  $q$select public.invite_person('new.teacher@EXAMPLE.org', 'Again', 'teacher', null)$q$);
select pg_temp.expect_refused('ops cannot change a role',
  $q$select public.update_person((select id from public.profile where email = 'new.teacher@example.org'), 'New Teacher', 'placement', null, true)$q$);
select public.update_person((select id from public.profile where email = 'new.teacher@example.org'), 'Asha Teacher', 'teacher', null, true);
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
  $q$select public.invite_person('p@example.org', 'P', 'student', null)$q$);
reset role;
select pg_temp.expect('admin actions audited',
  (select count(*) from public.audit_event where action in ('invite_person','update_person','set_batch_teacher','add_student_to_batch')), 4);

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
select pg_temp.expect_refused('partner cannot log interviews',
  $q$insert into public.placement_interview (student_id, company, held_on, stage, entered_by)
     values ((select student_id from public.enrolment limit 1), 'X', current_date, 'applied', app.me())$q$);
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
select pg_temp.expect('partner sees own teacher details, without notes',
  (select count(*) from public.staff_details(array[(select id from t_ids where k='pt')]) where phone = '+919876543210' and notes is null), 1);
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
