-- Online class link and Meet attendance helpers (migration 0033).
-- Runs after access_rules.sql, in its own session, so it defines its own helpers.

create function pg_temp.login(e text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', (select id::text from auth.users where email = e), false);
  set role authenticated;
end $$;
create function pg_temp.expect(label text, got bigint, want bigint) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL %: got %, expected %', label, got, want; end if;
  raise notice 'ok  %', label;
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

do $$
declare pa uuid := (select id from public.batch where name = 'Panaah Data Analytics 2026-27');
        co uuid := (select id from public.batch where name = 'College Data Analytics 2026-28');
        stu text := (select p.email from public.enrolment e join public.profile p on p.id = e.student_id
                      where e.batch_id = (select id from public.batch where name = 'Panaah Data Analytics 2026-27') and e.status = 'active' limit 1);
begin
  -- The batch's teacher sets the link; students of the batch can read it.
  perform pg_temp.login('teacher.one@example.org');
  perform public.set_batch_online(pa, 'https://meet.google.com/abc-defg-hij');
  reset role;
  perform pg_temp.expect('0033 teacher set the online link', (select count(*) from public.batch where id = pa and online_url = 'https://meet.google.com/abc-defg-hij'), 1);
  perform pg_temp.expect('0033 change is audited', (select count(*) from public.audit_event where action = 'set_batch_online'), 1);

  perform pg_temp.login(stu);
  perform pg_temp.expect('0033 student reads own batch link', (select count(*) from public.batch where id = pa and online_url is not null), 1);
  perform pg_temp.expect_refused('0033 student cannot set the link', format('select public.set_batch_online(%L, %L)', pa, 'https://meet.google.com/xyz-abcd-efg'));
  reset role;

  -- Another batch's teacher, and a bad link, are refused.
  perform pg_temp.login('teacher.two@example.org');
  perform pg_temp.expect_refused('0033 other teacher refused', format('select public.set_batch_online(%L, %L)', pa, 'https://meet.google.com/xyz-abcd-efg'));
  perform pg_temp.expect_refused('0033 non-https link refused', format('select public.set_batch_online(%L, %L)', co, 'http://meet.google.com/xyz'));
  perform pg_temp.expect_refused('0033 signed-in users cannot list Google ids', format('select * from public.batch_google_ids(%L)', pa));
  reset role;

  -- save_batch keeps each class time's online mark.
  perform pg_temp.login('ops.demo@example.org');
  perform public.save_batch(co, (select partner_id from public.batch where id = co), (select programme_id from public.batch where id = co),
    (select name from public.batch where id = co), (select starts_on from public.batch where id = co), (select planned_ends_on from public.batch where id = co),
    (select plan_cadence from public.batch where id = co), null,
    '[{"weekday":1,"start":"10:00","end":"12:00","online":true},{"weekday":3,"start":"10:00","end":"12:00"}]'::jsonb);
  reset role;
  perform pg_temp.expect('0033 online class time saved', (select count(*) from public.batch_class_slot where batch_id = co and online), 1);
  perform pg_temp.expect('0033 in-person class time saved', (select count(*) from public.batch_class_slot where batch_id = co and not online), 1);
end $$;
