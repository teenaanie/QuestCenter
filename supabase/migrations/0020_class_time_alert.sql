-- 0020: students are told when their batch's class days or times change (plan, Batch 2).
create or replace function public.save_batch(p_batch uuid, p_partner uuid, p_programme uuid, p_name text,
  p_starts date, p_ends date, p_cadence text, p_classroom_url text, p_slots jsonb, p_seen_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare old public.batch; v_id uuid := p_batch; v_course text; v_code text; s jsonb; v_old_class text; v_old_slots text; v_new_slots text;
begin
  if not app.manages_partner(p_partner) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_ends <= p_starts then raise exception 'The end date must be after the start date.' using errcode = 'P0001'; end if;
  if coalesce(trim(p_classroom_url), '') <> '' and (trim(p_classroom_url) !~ '^https://classroom\.google\.com/[^\s]+$' or length(trim(p_classroom_url)) > 300) then
    raise exception 'Paste the class link from Google Classroom (it starts https://classroom.google.com/).' using errcode = 'P0001';
  end if;
  -- The /c/<code> part of a class link is the course id in base64.
  v_code := substring(trim(p_classroom_url) from '/c/([A-Za-z0-9_-]+)');
  if v_code is not null then
    begin
      v_course := convert_from(decode(rpad(translate(v_code, '-_', '+/'), ((length(v_code) + 3) / 4) * 4, '='), 'base64'), 'UTF8');
      if v_course !~ '^[0-9]{6,20}$' then v_course := null; end if;
    exception when others then v_course := null;
    end;
  end if;

  if p_batch is null then
    insert into public.batch (partner_id, programme_id, name, starts_on, ends_on, planned_ends_on, plan_cadence, classroom_course_id)
    values (p_partner, p_programme, trim(p_name), p_starts, p_ends, p_ends, p_cadence, v_course)
    returning id into v_id;
  else
    select * into old from public.batch where id = p_batch for update;
    if not found or not app.manages_partner(old.partner_id) then raise exception 'not allowed' using errcode = '42501'; end if;
    if p_partner <> old.partner_id and not app.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
    if p_seen_at is not null and old.updated_at > p_seen_at then
      raise exception 'Someone else changed this batch since you opened it. Reload to see their change.' using errcode = 'P0001';
    end if;
    update public.batch set partner_id = p_partner, programme_id = p_programme, name = trim(p_name),
      starts_on = p_starts, planned_ends_on = p_ends, ends_on = p_ends, plan_cadence = p_cadence,
      classroom_course_id = coalesce(v_course, case when coalesce(trim(p_classroom_url),'') = '' then null else classroom_course_id end),
      updated_at = now()
     where id = p_batch;
  end if;

  -- Classroom link lives with the batch's content links.
  select url into v_old_class from public.batch_resource where batch_id = v_id and kind = 'classroom' and active;
  if coalesce(trim(p_classroom_url), '') is distinct from coalesce(v_old_class, '') then
    update public.batch_resource set active = false where batch_id = v_id and kind = 'classroom' and active;
    if coalesce(trim(p_classroom_url), '') <> '' then
      insert into public.batch_resource (batch_id, kind, title, url, sort, created_by)
      values (v_id, 'classroom', 'Google Classroom', trim(p_classroom_url), -1, app.me());
    end if;
    if p_batch is not null then
      perform app.notify_batch_students(v_id, 'batch_classroom', 'Your Google Classroom link changed', null, '/student/batch');
    end if;
  end if;

  if p_slots is not null then
    if jsonb_typeof(p_slots) <> 'array' or jsonb_array_length(p_slots) > 14 then
      raise exception 'bad timetable' using errcode = '22023';
    end if;
    select string_agg(weekday || ' ' || start_time || '-' || end_time, ',' order by weekday, start_time)
      into v_old_slots from public.batch_class_slot where batch_id = v_id;
    delete from public.batch_class_slot where batch_id = v_id;
    for s in select * from jsonb_array_elements(p_slots) loop
      if (s->>'end')::time <= (s->>'start')::time then
        raise exception 'Each class must end after it starts.' using errcode = 'P0001';
      end if;
      insert into public.batch_class_slot (batch_id, weekday, start_time, end_time)
      values (v_id, (s->>'weekday')::int, (s->>'start')::time, (s->>'end')::time);
    end loop;
    select string_agg(weekday || ' ' || start_time || '-' || end_time, ',' order by weekday, start_time)
      into v_new_slots from public.batch_class_slot where batch_id = v_id;
    if p_batch is not null and v_old_slots is distinct from v_new_slots then
      perform app.notify_batch_students(v_id, 'batch_times', 'Your class days or times changed', null, '/student/batch');
    end if;
  end if;

  perform app.recompute_batch_end(v_id);
  if p_batch is not null and (old.starts_on <> p_starts or old.planned_ends_on <> p_ends) then
    perform app.notify_batch_students(v_id, 'batch_dates', 'Your batch dates changed',
      'Now ' || to_char(p_starts, 'DD Mon YYYY') || ' to ' || to_char((select ends_on from public.batch where id = v_id), 'DD Mon YYYY') || '.', '/student/batch');
  end if;
  perform app.audit('save_batch', 'batch', v_id::text,
    case when p_batch is null then null else jsonb_build_object('name', old.name, 'starts', old.starts_on, 'ends', old.planned_ends_on, 'partner', old.partner_id) end,
    jsonb_build_object('name', trim(p_name), 'starts', p_starts, 'ends', p_ends, 'partner', p_partner, 'classroom', nullif(trim(p_classroom_url),'')));
  return v_id;
end $$;

-- Partner users see and edit notes on their own partner's teachers (plan: who-can-do-what table).
-- Notes on TQC teachers stay with ops and founders.
create or replace function app.can_see_staff_notes(p_profile uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_staff() or exists (
    select 1 from public.profile p
     where p.id = p_profile and app.my_role() = 'partner'
       and p.partner_id = app.my_partner() and p.partner_id <> app.tqc_org())
$$;
grant execute on function app.can_see_staff_notes(uuid) to authenticated;

create or replace function public.staff_details(p_ids uuid[])
returns table (profile_id uuid, phone text, qualification text, notes text,
               address_line text, city text, state text, pin text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select d.profile_id, d.phone, d.qualification, case when app.can_see_staff_notes(d.profile_id) then d.notes end,
         d.address_line, d.city, d.state, d.pin, d.updated_at
    from public.staff_detail d
   where d.profile_id = any(p_ids) and app.can_see_staff_detail(d.profile_id)
$$;

create or replace function public.save_staff(p_profile uuid, p_role public.app_role, p_email text, p_name text, p_home uuid,
  p_level text, p_active boolean, p_phone text, p_qualification text, p_notes text,
  p_address_line text, p_city text, p_state text, p_pin text, p_seen_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare old public.profile; v_id uuid := p_profile; v_email text := lower(trim(p_email)); v_lead text;
begin
  if p_role not in ('teacher','partner','placement','ops','super_admin') then
    raise exception 'Use the batch page to add students.' using errcode = 'P0001';
  end if;
  if p_role = 'partner' and p_home is null then raise exception 'Choose the partner organisation.' using errcode = 'P0001'; end if;
  if p_role = 'partner' and coalesce(p_level, '') not in ('admin','viewer') then
    raise exception 'Choose admin or viewer.' using errcode = 'P0001';
  end if;
  -- Who may: ops/founders by role rules; a partner admin only teachers and users of their own organisation.
  if app.is_staff() then
    if not app.may_assign_role(p_role) then raise exception 'not allowed' using errcode = '42501'; end if;
  elsif not (p_role in ('teacher','partner') and p_home is not null and p_home <> app.tqc_org() and app.manages_partner(p_home)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if p_profile is null then
    if exists (select 1 from public.profile where lower(email) = v_email) then
      raise exception 'Someone with this email is already in Mera Safar.' using errcode = 'P0001';
    end if;
    insert into public.profile (email, full_name, role, partner_id, partner_level, active)
    values (v_email, trim(p_name), p_role, case when p_role in ('ops','super_admin','placement') then null else p_home end,
            case when p_role = 'partner' then p_level end, true)
    returning id into v_id;
  else
    select * into old from public.profile where id = p_profile for update;
    if not found then raise exception 'no such person' using errcode = 'P0002'; end if;
    if not app.is_staff() and not (old.role in ('teacher','partner') and old.partner_id = p_home and old.partner_id = app.my_partner()) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    if app.my_role() = 'ops' and old.role in ('ops','super_admin') then raise exception 'not allowed' using errcode = '42501'; end if;
    if p_role <> old.role and not app.is_founder() then raise exception 'Only a founder can change someone''s role.' using errcode = 'P0001'; end if;
    if p_seen_at is not null and old.updated_at > p_seen_at then
      raise exception 'Someone else changed this person since you opened it. Reload to see their change.' using errcode = 'P0001';
    end if;
    if p_profile = app.me() and (not p_active or p_role <> old.role) then
      raise exception 'You cannot change your own role or switch yourself off.' using errcode = 'P0001';
    end if;
    if v_email <> lower(old.email) then
      if old.auth_user_id is not null and not app.is_staff() then
        raise exception 'This person has already signed in, so only TQC can change their email.' using errcode = 'P0001';
      end if;
      if exists (select 1 from public.profile where lower(email) = v_email and id <> p_profile) then
        raise exception 'That email is already used by someone else in Mera Safar.' using errcode = 'P0001';
      end if;
    end if;
    -- Keep the app usable: a founder, and a partner admin per partner, always remain.
    if old.role = 'super_admin' and (p_role <> 'super_admin' or not p_active)
       and not exists (select 1 from public.profile where role = 'super_admin' and active and id <> p_profile) then
      raise exception 'Mera Safar needs at least one founder.' using errcode = 'P0001';
    end if;
    if old.role = 'partner' and old.partner_level = 'admin' and (p_level <> 'admin' or not p_active or p_role <> 'partner')
       and not exists (select 1 from public.profile where role = 'partner' and partner_level = 'admin' and active
                        and partner_id = old.partner_id and id <> p_profile) then
      raise exception 'Every partner needs at least one admin. Add another admin first.' using errcode = 'P0001';
    end if;
    if old.role = 'teacher' and not p_active then
      select string_agg(b.name, ', ') into v_lead from public.batch_teacher bt join public.batch b on b.id = bt.batch_id
       where bt.teacher_id = p_profile and bt.is_lead and not b.archived and b.ends_on >= current_date;
      if v_lead is not null then
        raise exception 'Make someone else lead teacher of % first.', v_lead using errcode = 'P0001';
      end if;
    end if;
    update public.profile set email = v_email, full_name = trim(p_name), role = p_role,
      partner_id = case when p_role in ('ops','super_admin','placement') then null else p_home end,
      partner_level = case when p_role = 'partner' then p_level end, active = p_active, updated_at = now()
     where id = p_profile;
    if not p_active then delete from public.batch_teacher where teacher_id = p_profile and not is_lead; end if;
  end if;

  insert into public.staff_detail (profile_id, phone, qualification, notes, address_line, city, state, pin, updated_by)
  values (v_id, app.norm_phone(p_phone), nullif(trim(p_qualification),''),
          case when app.can_see_staff_notes(v_id) then nullif(trim(p_notes),'') end,
          nullif(trim(p_address_line),''), nullif(trim(p_city),''), nullif(trim(p_state),''), nullif(trim(p_pin),''), app.me())
  on conflict (profile_id) do update set phone = excluded.phone, qualification = excluded.qualification,
    notes = case when app.can_see_staff_notes(v_id) then excluded.notes else public.staff_detail.notes end,
    address_line = excluded.address_line, city = excluded.city, state = excluded.state, pin = excluded.pin,
    updated_at = now(), updated_by = app.me();

  perform app.audit('save_staff', 'profile', v_id::text,
    case when old.id is null then null else jsonb_build_object('name', old.full_name, 'role', old.role, 'home', old.partner_id, 'active', old.active, 'email', old.email) end,
    jsonb_build_object('name', trim(p_name), 'role', p_role, 'home', p_home, 'level', p_level, 'active', p_active, 'email', v_email));
  return v_id;
end $$;
