-- 0023: anyone who isn't a student can update their own contact details on
-- "My profile": phone, address, and (teachers) qualification. Name, email,
-- role, organisation and TQC's notes stay with the people who manage them.

create or replace function public.save_my_profile(p_phone text, p_qualification text,
  p_address_line text, p_city text, p_state text, p_pin text)
returns void language plpgsql security definer set search_path = '' as $$
declare me public.profile; before jsonb;
begin
  select * into me from public.profile where id = app.me();
  if not found or not me.active then raise exception 'not allowed' using errcode = '42501'; end if;
  if me.role = 'student' then
    raise exception 'Students update their details on My details.' using errcode = 'P0001';
  end if;
  if nullif(trim(p_pin), '') is not null and trim(p_pin) !~ '^[1-9][0-9]{5}$' then
    raise exception 'A PIN code is 6 digits.' using errcode = 'P0001';
  end if;
  select to_jsonb(d) - 'notes' - 'updated_by' - 'updated_at' into before from public.staff_detail d where d.profile_id = me.id;

  insert into public.staff_detail (profile_id, phone, qualification, address_line, city, state, pin, updated_by)
  values (me.id, app.norm_phone(p_phone),
          case when me.role = 'teacher' then nullif(trim(p_qualification), '') end,
          nullif(trim(p_address_line), ''), nullif(trim(p_city), ''), nullif(trim(p_state), ''), nullif(trim(p_pin), ''), me.id)
  on conflict (profile_id) do update set
    phone = excluded.phone,
    qualification = case when me.role = 'teacher' then excluded.qualification else public.staff_detail.qualification end,
    address_line = excluded.address_line, city = excluded.city, state = excluded.state, pin = excluded.pin,
    updated_at = now(), updated_by = me.id;

  -- A partner user is also a contact of their partner: keep that phone in step.
  update public.partner_contact set phone = app.norm_phone(p_phone), updated_at = now()
   where profile_id = me.id and active;

  perform app.audit('save_my_profile', 'profile', me.id::text, before,
    jsonb_build_object('phone', app.norm_phone(p_phone), 'city', nullif(trim(p_city), '')));
end $$;

revoke all on function public.save_my_profile(text, text, text, text, text, text) from public, anon;
grant execute on function public.save_my_profile(text, text, text, text, text, text) to authenticated;
