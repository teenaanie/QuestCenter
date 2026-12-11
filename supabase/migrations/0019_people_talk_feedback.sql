-- 0019: people, Talk to Us and feedback gaps from the final audit.
--  1. update_student_identity: change a student's name and email only.
--  2. invite_person / update_person (0006) closed: they skipped the 0010 guards.
--  3. support_reopen: a student reopens their own closed request.
--  4. request_join alerts the batch's teachers, the partner's admins and founders.
--  5. Ops and founders read who answered a feedback form (already allowed by
--     read_response); no change needed in the database.
--  6. "End of course feedback" is only for students who completed the batch;
--     other forms only for students still in it.
--  7. add_student_to_batch: names the other batch, and handles pending requests.

-- ---------------------------------------------------------------- 1. name and email
create function public.update_student_identity(p_student uuid, p_name text, p_email text)
returns text language plpgsql security definer set search_path = '' as $$
declare old public.profile; v_email text := lower(trim(p_email));
begin
  select * into old from public.profile where id = p_student and role = 'student' for update;
  if not found or not app.can_edit_student(p_student) then raise exception 'not allowed' using errcode = '42501'; end if;
  if length(trim(p_name)) not between 1 and 120 then raise exception 'Enter the student''s name.' using errcode = 'P0001'; end if;
  if v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'Enter a valid email address.' using errcode = 'P0001';
  end if;
  if v_email <> lower(old.email) then
    if old.auth_user_id is not null and not app.is_staff() then
      raise exception 'This student has already signed in, so only TQC can change their email.' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.profile where lower(email) = v_email and id <> p_student)
       or exists (select 1 from public.profile_email where lower(email) = v_email and profile_id <> p_student) then
      raise exception 'That email is already used by someone else in Mera Safar.' using errcode = 'P0001';
    end if;
  end if;
  update public.profile set full_name = trim(p_name), email = v_email, updated_at = now() where id = p_student;
  perform app.audit('update_student_identity', 'profile', p_student::text,
    jsonb_build_object('name', old.full_name, 'email', old.email), jsonb_build_object('name', trim(p_name), 'email', v_email));
  return case when v_email <> lower(old.email) and old.auth_user_id is not null then 'email_changed_signed_in'
              when v_email <> lower(old.email) then 'email_changed' else 'saved' end;
end $$;
revoke all on function public.update_student_identity(uuid, text, text) from public, anon;
grant execute on function public.update_student_identity(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- 2. old functions
revoke execute on function public.invite_person(text, text, public.app_role, uuid) from public, anon, authenticated;
revoke execute on function public.update_person(uuid, text, public.app_role, uuid, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------- 3. reopen
create function public.support_reopen(p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.support_request;
begin
  select * into s from public.support_request where id = p_request for update;
  if not found or s.student_id <> app.me() then raise exception 'not allowed' using errcode = '42501'; end if;
  if s.status <> 'closed' then raise exception 'This conversation is already open.' using errcode = 'P0001'; end if;
  update public.support_request set status = 'sent', updated_at = now() where id = p_request;
  perform app.audit('support_reopen', 'support_request', p_request::text, null, jsonb_build_object('status', 'sent'));
  -- Whoever handles it hears first; with nobody assigned, the right TQC team.
  insert into public.notification (profile_id, kind, title, link)
  select p.id, 'support_reopened', 'Reopened by the student: ' || s.subject, '/talk/' || s.id
    from public.profile p
   where p.active and p.id is distinct from s.about_teacher_id and (
         (s.assigned_to is not null and p.id = s.assigned_to)
      or (s.assigned_to is null and p.role = any (case when s.founder_only then array['super_admin']::public.app_role[]
                                                       else array['ops','super_admin']::public.app_role[] end)));
end $$;
revoke all on function public.support_reopen(uuid) from public, anon;
grant execute on function public.support_reopen(uuid) to authenticated;

-- ---------------------------------------------------------------- 4. join alerts
create or replace function public.request_join(p_code text, p_name text, p_phone text, p_background jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare v_batch uuid; v_email text; v_profile uuid; v_role public.app_role; v_status text;
begin
  select j.batch_id into v_batch from public.batch_join j join public.batch b on b.id = j.batch_id
   where j.code = lower(trim(p_code)) and j.active and not b.archived and b.ends_on >= current_date;
  if v_batch is null then raise exception 'This join link has expired or been switched off. Ask your teacher for a new one.' using errcode = 'P0001'; end if;
  select email into v_email from auth.users where id = auth.uid();
  if v_email is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select id, role into v_profile, v_role from public.profile where lower(email) = lower(v_email);
  if v_profile is not null and v_role <> 'student' then
    raise exception 'This account is already in Mera Safar as staff.' using errcode = 'P0001';
  end if;
  if v_profile is not null then
    select status into v_status from public.enrolment where student_id = v_profile and status in ('active','pending');
    if v_status = 'pending' then return 'already_requested'; end if;
    if v_status = 'active' then return 'already_in_batch'; end if;
  else
    insert into public.profile (email, full_name, role, partner_id, auth_user_id)
    values (lower(v_email), trim(p_name), 'student', app.batch_partner(v_batch), auth.uid()) returning id into v_profile;
  end if;
  if coalesce(trim(p_phone), '') <> '' then
    insert into public.student_detail (profile_id, phone) values (v_profile, app.norm_phone(p_phone))
    on conflict (profile_id) do update set phone = excluded.phone;
  end if;
  insert into public.enrolment (student_id, batch_id, status, background)
  values (v_profile, v_batch, 'pending', coalesce(p_background, '{}'::jsonb));
  -- Everyone who can approve: the batch's teachers, the partner's admins, and founders.
  insert into public.notification (profile_id, kind, title, link)
  select distinct p.id, 'join_request', trim(p_name) || ' asked to join', '/batch/' || v_batch || '/people'
    from public.profile p
   where p.active and (
         p.id in (select bt.teacher_id from public.batch_teacher bt where bt.batch_id = v_batch)
      or (p.role = 'partner' and p.partner_level = 'admin' and p.partner_id = app.batch_partner(v_batch))
      or p.role = 'super_admin');
  insert into public.audit_event(actor_id, action, entity, entity_id, after)
  values (v_profile, 'request_join', 'batch', v_batch::text, jsonb_build_object('email', lower(v_email)));
  return 'requested';
end $$;

-- ---------------------------------------------------------------- 6. which forms a student gets
-- The end-of-course form is for students who completed that batch; every other
-- form is for students still in it.
create function app.form_is_for_me(f_batch uuid, f_title text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.enrolment e
     where e.student_id = app.me() and e.batch_id = f_batch
       and case when f_title = 'End of course feedback' then e.status = 'completed' else e.status = 'active' end)
$$;
grant execute on function app.form_is_for_me(uuid, text) to authenticated;

drop policy read_form on public.feedback_form;
create policy read_form on public.feedback_form for select to authenticated using (
  app.can_see_batch(batch_id) and (app.my_role() <> 'student' or app.form_is_for_me(batch_id, title)));

drop policy give_response on public.feedback_response;
create policy give_response on public.feedback_response for insert to authenticated with check (
  student_id = app.me() and app.my_role() = 'student'
  and exists (select 1 from public.feedback_form f where f.id = form_id
              and app.form_is_for_me(f.batch_id, f.title) and (f.closes_on is null or f.closes_on >= current_date))
);

-- ---------------------------------------------------------------- 7. adding a student
create or replace function public.add_student_to_batch(p_batch uuid, p_email text, p_name text, p_background jsonb)
returns text
language plpgsql security definer set search_path = '' as $$
declare v_student uuid; v_role public.app_role; v_result text := 'enrolled';
        v_other uuid; v_other_status text; v_other_name text;
begin
  if not app.can_edit_batch(p_batch) then raise exception 'not allowed' using errcode = '42501'; end if;
  select id, role into v_student, v_role from public.profile where lower(email) = lower(trim(p_email));
  if v_student is null then
    insert into public.profile (email, full_name, role)
    values (lower(trim(p_email)), trim(p_name), 'student') returning id into v_student;
    v_result := 'added';
  elsif v_role <> 'student' then
    raise exception '% is already in Mera Safar as a %, not a student.', trim(p_email), v_role using errcode = 'P0001';
  end if;

  select e.batch_id, e.status into v_other, v_other_status
    from public.enrolment e where e.student_id = v_student and e.status in ('active','pending');
  if v_other = p_batch and v_other_status = 'active' then return 'already'; end if;
  if v_other = p_batch and v_other_status = 'pending' then return 'already_pending'; end if;
  if v_other is not null then
    -- Name the other batch only if the person adding can see it.
    select case when app.can_see_batch(v_other) then '"' || b.name || '"' else 'another TQC batch' end
      into v_other_name from public.batch b where b.id = v_other;
    if v_other_status = 'pending' then
      raise exception '% has asked to join % and is waiting for approval there. Ops or a founder can move them.', trim(p_email), v_other_name using errcode = 'P0001';
    end if;
    raise exception '% is already in %. Ops or a founder can transfer them.', trim(p_email), v_other_name using errcode = 'P0001';
  end if;

  insert into public.enrolment (student_id, batch_id, background)
  values (v_student, p_batch, coalesce(p_background, '{}'::jsonb));
  insert into public.audit_event(actor_id, action, entity, entity_id, before, after)
  values (app.me(), 'add_student_to_batch', 'enrolment', v_student::text, null,
          jsonb_build_object('batch', p_batch, 'result', v_result));
  return v_result;
end $$;

-- ---------------------------------------------------------------- 8. opening a request
-- The read rule looked the row up by id, which an INSERT ... RETURNING cannot
-- see yet, so the app's "open a request" always failed for students. Check the
-- row's own student first.
drop policy read_request on public.support_request;
create policy read_request on public.support_request for select to authenticated
  using (student_id = app.me() or app.can_handle_request(id));
