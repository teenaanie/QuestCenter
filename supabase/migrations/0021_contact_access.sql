-- 0021: one list per partner. "People who sign in" are now contacts with portal
-- access. A contact can have no access, admin access or viewer access, and the
-- list shows whether they have signed in yet (testing feedback #9/#10, 12 Dec).

alter table public.partner_contact add column profile_id uuid references public.profile(id);
create unique index partner_contact_one_profile on public.partner_contact(profile_id) where active and profile_id is not null;
create index partner_contact_profile_idx on public.partner_contact(profile_id);

-- Gives a contact portal access (p_level 'admin' or 'viewer') or takes it away (null).
-- Access is a partner sign-in profile, created and changed through save_staff, so
-- the same permission, email and "at least one admin" rules apply.
create function public.set_contact_access(p_contact uuid, p_level text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.partner_contact; p public.profile; v_prof uuid; v_kind text;
begin
  select * into c from public.partner_contact where id = p_contact and active for update;
  if not found then raise exception 'no such contact' using errcode = 'P0002'; end if;
  if not app.manages_partner(c.partner_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_level is not null and p_level not in ('admin','viewer') then
    raise exception 'Choose no access, admin or viewer.' using errcode = 'P0001';
  end if;
  select kind into v_kind from public.partner_org where id = c.partner_id;

  if c.profile_id is not null then select * into p from public.profile where id = c.profile_id; end if;

  if p_level is null then
    if p.id is not null and p.active then
      if p.id = app.me() then raise exception 'You cannot take away your own access.' using errcode = 'P0001'; end if;
      perform public.save_staff(p.id, 'partner', p.email, p.full_name, c.partner_id, p.partner_level, false,
        c.phone, null, null, c.address_line, c.city, c.state, c.pin);
    end if;
    return c.profile_id;
  end if;

  if v_kind = 'tqc' then
    raise exception 'TQC people sign in as staff or teachers. Add them under TQC staff or Teachers.' using errcode = 'P0001';
  end if;
  if coalesce(trim(c.email), '') = '' then
    raise exception 'Give an email address (the Google account they will use) to give % access.', c.name using errcode = 'P0001';
  end if;

  if p.id is null then
    select * into p from public.profile where lower(email) = lower(c.email);
    if p.id is not null then
      if p.role <> 'partner' then
        raise exception '% is already in Mera Safar as a %. Use a different email for partner access.', c.email,
          case p.role when 'teacher' then 'teacher' when 'student' then 'student' else 'TQC staff member' end using errcode = 'P0001';
      end if;
      if p.partner_id is distinct from c.partner_id then
        raise exception '% already signs in for another partner.', c.email using errcode = 'P0001';
      end if;
      if exists (select 1 from public.partner_contact where profile_id = p.id and active and id <> c.id) then
        raise exception '% already has access through another contact on this page.', c.email using errcode = 'P0001';
      end if;
    end if;
  end if;

  if p.id is not null and p.id = app.me() and (p.partner_level is distinct from p_level or not p.active) then
    raise exception 'You cannot change your own access.' using errcode = 'P0001';
  end if;

  v_prof := public.save_staff(p.id, 'partner', c.email, c.name, c.partner_id, p_level, true,
    c.phone, null, null, c.address_line, c.city, c.state, c.pin);
  update public.partner_contact set profile_id = v_prof where id = c.id and profile_id is distinct from v_prof;
  perform app.audit('set_contact_access', 'partner_contact', c.id::text,
    jsonb_build_object('level', case when p.active then p.partner_level end),
    jsonb_build_object('level', p_level, 'profile', v_prof));
  return v_prof;
end $$;

-- Saves a contact and its portal access in one step, so a refused access change
-- (e.g. the last admin) leaves the contact unchanged too.
create function public.save_contact(p_contact uuid, p_partner uuid, p_name text, p_role_title text,
  p_phone text, p_email text, p_primary boolean, p_notes text,
  p_address_line text, p_city text, p_state text, p_pin text, p_access text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  v_id := public.save_partner_contact(p_contact, p_partner, p_name, p_role_title, p_phone, p_email, p_primary, p_notes,
    p_address_line, p_city, p_state, p_pin);
  if p_access is not null and p_access <> 'keep' then
    perform public.set_contact_access(v_id, nullif(p_access, 'none'));
  end if;
  return v_id;
end $$;

-- Removing a contact also takes away their sign-in (refused if they're the last admin).
create or replace function public.remove_partner_contact(p_contact uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.partner_contact; v_next uuid;
begin
  select * into c from public.partner_contact where id = p_contact and active for update;
  if not found or not app.manages_partner(c.partner_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if c.profile_id is not null and exists (select 1 from public.profile where id = c.profile_id and active) then
    perform public.set_contact_access(p_contact, null);
  end if;
  update public.partner_contact set active = false, is_primary = false, updated_at = now() where id = p_contact;
  if c.is_primary then
    select id into v_next from public.partner_contact where partner_id = c.partner_id and active order by created_at limit 1;
    if v_next is not null then update public.partner_contact set is_primary = true where id = v_next; end if;
  end if;
  perform app.audit('remove_partner_contact', 'partner_contact', p_contact::text, jsonb_build_object('name', c.name), null);
end $$;

-- The contact list with access and sign-in status, for TQC, placement and the partner's own users.
create function public.partner_contacts(p_partner uuid)
returns table (id uuid, name text, role_title text, phone text, email text, is_primary boolean, notes text,
  address_line text, city text, state text, pin text, updated_at timestamptz,
  profile_id uuid, access text, signed_in boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.role_title, c.phone, c.email, c.is_primary, c.notes,
         c.address_line, c.city, c.state, c.pin, c.updated_at,
         c.profile_id, case when p.active then p.partner_level end, (p.active and p.auth_user_id is not null)
    from public.partner_contact c left join public.profile p on p.id = c.profile_id
   where c.partner_id = p_partner and c.active
     and (app.is_staff() or app.my_role() = 'placement' or (app.my_role() = 'partner' and app.my_partner() = p_partner))
   order by c.is_primary desc, c.name
$$;

revoke all on function public.set_contact_access(uuid, text), public.partner_contacts(uuid),
  public.save_contact(uuid, uuid, text, text, text, text, boolean, text, text, text, text, text, text) from public, anon;
grant execute on function public.set_contact_access(uuid, text), public.partner_contacts(uuid),
  public.save_contact(uuid, uuid, text, text, text, text, boolean, text, text, text, text, text, text) to authenticated;

-- Existing partner users become contacts: link a contact with the same email, or add one.
with m as (
  select distinct on (p.id) p.id as profile_id, c.id as contact_id
    from public.profile p join public.partner_contact c
      on c.partner_id = p.partner_id and c.active and lower(c.email) = lower(p.email)
   where p.role = 'partner' and c.profile_id is null
   order by p.id, c.is_primary desc, c.created_at
)
update public.partner_contact c set profile_id = m.profile_id from m
 where c.id = m.contact_id
   and not exists (select 1 from public.partner_contact x where x.profile_id = m.profile_id and x.active);

insert into public.partner_contact (partner_id, name, phone, email, is_primary, profile_id, address_line, city, state, pin)
select p.partner_id, p.full_name, d.phone, lower(p.email), false, p.id, d.address_line, d.city, d.state, d.pin
  from public.profile p left join public.staff_detail d on d.profile_id = p.id
 where p.role = 'partner' and p.partner_id is not null
   and not exists (select 1 from public.partner_contact c where c.profile_id = p.id and c.active);

update public.partner_contact c set is_primary = true
 where c.id in (select distinct on (partner_id) id from public.partner_contact
                 where active order by partner_id, created_at)
   and not exists (select 1 from public.partner_contact x where x.partner_id = c.partner_id and x.active and x.is_primary);
