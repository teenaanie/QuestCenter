-- 0006_admin: adding people, students and teachers (PRD FR-AUTH-3, FR-ADM-1, FR-ADM-4).
--
-- Before this, ops could write any profile row directly, so an ops user could
-- make themselves super admin. Now only a super admin writes profiles directly;
-- everyone else goes through the audited functions below:
--   invite_person          ops: teacher, student, placement, partner; super admin: any role
--   update_person          ops: name and active for non-staff; super admin: also role and organisation
--   add_student_to_batch   ops, or a teacher of that batch (FR-AUTH-3)
--   end_enrolment          ops, or a teacher of that batch
--   set_batch_teacher      ops
-- Partners, programmes and batches stay plain staff writes (0001).

drop policy staff_write_profile on public.profile;
create policy admin_write_profile on public.profile for all to authenticated
  using (app.my_role() = 'super_admin') with check (app.my_role() = 'super_admin');

create function app.may_assign_role(r public.app_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select case app.my_role()
    when 'super_admin' then true
    when 'ops' then r in ('teacher','student','placement','partner')
    else false
  end
$$;

create function public.invite_person(p_email text, p_name text, p_role public.app_role, p_partner uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not app.may_assign_role(p_role) then raise exception 'not allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.profile where lower(email) = lower(trim(p_email))) then
    raise exception 'Someone with this email is already in Mera Safar.' using errcode = 'P0001';
  end if;
  insert into public.profile (email, full_name, role, partner_id)
  values (lower(trim(p_email)), trim(p_name), p_role, p_partner)
  returning id into v_id;
  insert into public.audit_event(actor_id, action, entity, entity_id, before, after)
  values (app.me(), 'invite_person', 'profile', v_id::text, null,
          jsonb_build_object('role', p_role, 'partner', p_partner));
  return v_id;
end $$;

create function public.update_person(p_profile uuid, p_name text, p_role public.app_role, p_partner uuid, p_active boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare old public.profile;
begin
  select * into old from public.profile where id = p_profile for update;
  if not found then raise exception 'no such person' using errcode = 'P0002'; end if;
  -- Ops may not touch staff accounts, and may not change roles or organisations.
  if app.my_role() = 'ops' then
    if old.role in ('ops','super_admin') or p_role <> old.role or p_partner is distinct from old.partner_id then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  elsif coalesce(app.my_role() <> 'super_admin', true) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_profile = app.me() and (not p_active or p_role <> old.role) then
    raise exception 'You cannot change your own role or switch yourself off.' using errcode = 'P0001';
  end if;
  update public.profile set full_name = trim(p_name), role = p_role, partner_id = p_partner, active = p_active
   where id = p_profile;
  insert into public.audit_event(actor_id, action, entity, entity_id, before, after)
  values (app.me(), 'update_person', 'profile', p_profile::text,
          jsonb_build_object('name', old.full_name, 'role', old.role, 'partner', old.partner_id, 'active', old.active),
          jsonb_build_object('name', trim(p_name), 'role', p_role, 'partner', p_partner, 'active', p_active));
end $$;

-- Returns 'added' (new person), 'enrolled' (existing student, no current batch) or 'already' (in this batch).
create function public.add_student_to_batch(p_batch uuid, p_email text, p_name text, p_background jsonb)
returns text
language plpgsql security definer set search_path = '' as $$
declare v_student uuid; v_role public.app_role; v_current uuid; v_result text := 'enrolled';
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

  select batch_id into v_current from public.enrolment where student_id = v_student and status = 'active';
  if v_current = p_batch then return 'already'; end if;
  if v_current is not null then
    raise exception '% is already in another batch. Ops can move them.', trim(p_email) using errcode = 'P0001';
  end if;

  insert into public.enrolment (student_id, batch_id, background)
  values (v_student, p_batch, coalesce(p_background, '{}'::jsonb));
  insert into public.audit_event(actor_id, action, entity, entity_id, before, after)
  values (app.me(), 'add_student_to_batch', 'enrolment', v_student::text, null,
          jsonb_build_object('batch', p_batch, 'result', v_result));
  return v_result;
end $$;

create function public.end_enrolment(p_enrolment uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_batch uuid; v_old text;
begin
  if p_status not in ('completed','dropped') then raise exception 'bad status' using errcode = '22023'; end if;
  select batch_id, status into v_batch, v_old from public.enrolment where id = p_enrolment for update;
  if not found or not app.can_edit_batch(v_batch) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.enrolment set status = p_status where id = p_enrolment;
  insert into public.audit_event(actor_id, action, entity, entity_id, before, after)
  values (app.me(), 'end_enrolment', 'enrolment', p_enrolment::text,
          jsonb_build_object('status', v_old), jsonb_build_object('status', p_status));
end $$;

create function public.set_batch_teacher(p_batch uuid, p_teacher uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_on then
    if not exists (select 1 from public.profile where id = p_teacher and role = 'teacher' and active) then
      raise exception 'That person is not an active teacher.' using errcode = 'P0001';
    end if;
    insert into public.batch_teacher (batch_id, teacher_id) values (p_batch, p_teacher) on conflict do nothing;
  else
    delete from public.batch_teacher where batch_id = p_batch and teacher_id = p_teacher;
  end if;
  insert into public.audit_event(actor_id, action, entity, entity_id, before, after)
  values (app.me(), 'set_batch_teacher', 'batch', p_batch::text, null,
          jsonb_build_object('teacher', p_teacher, 'on', p_on));
end $$;

revoke all on function app.may_assign_role(public.app_role) from public;
grant execute on function app.may_assign_role(public.app_role) to authenticated;
revoke all on function public.invite_person(text, text, public.app_role, uuid) from public, anon;
revoke all on function public.update_person(uuid, text, public.app_role, uuid, boolean) from public, anon;
revoke all on function public.add_student_to_batch(uuid, text, text, jsonb) from public, anon;
revoke all on function public.end_enrolment(uuid, text) from public, anon;
revoke all on function public.set_batch_teacher(uuid, uuid, boolean) from public, anon;
grant execute on function public.invite_person(text, text, public.app_role, uuid),
  public.update_person(uuid, text, public.app_role, uuid, boolean),
  public.add_student_to_batch(uuid, text, text, jsonb),
  public.end_enrolment(uuid, text), public.set_batch_teacher(uuid, uuid, boolean) to authenticated;
