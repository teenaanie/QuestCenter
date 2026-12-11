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
    ('partner.panaah@example.org',  21, 20, 1),  -- own organisation only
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
select pg_temp.expect_refused('teacher marks placement ready',
  'select public.set_placement_ready((select id from public.enrolment limit 1), true)');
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

-- Placement may mark a student ready, and it is audited.
select pg_temp.login('placement.demo@example.org');
select public.set_placement_ready((select id from public.enrolment order by created_at limit 1), true);
reset role;
select pg_temp.expect('placement change audited', (select count(*) from public.audit_event where action = 'set_placement_ready'), 1);

-- Signed-out visitors read nothing.
set role anon;
select pg_temp.expect_refused('anon reads profiles', 'select count(*) from public.profile');
reset role;
