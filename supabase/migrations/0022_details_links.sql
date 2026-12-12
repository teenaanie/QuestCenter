-- 0022: optional About, website and Google Maps links (testing round 2, #18 #28, K, L).
--
-- Partners: About, website, Maps link. Contacts and staff: Maps link for their
-- address. Batches: class location (address and Maps link). Programmes: About
-- and website. Each is set by its own small audited function, called after the
-- record's existing save, so the long save functions keep their signatures.

create function app.is_maps_link(u text) returns boolean language sql immutable set search_path = '' as $$
  select u is null or (length(u) <= 500 and u ~ '^https://[^\s]+$' and (
    u ~* '^https://(www\.)?google\.[a-z.]+/maps' or
    u ~* '^https://maps\.google\.[a-z.]+/' or
    u ~* '^https://(www\.)?goo\.gl/maps/' or
    u ~* '^https://maps\.app\.goo\.gl/'))
$$;

create function app.is_web_link(u text) returns boolean language sql immutable set search_path = '' as $$
  select u is null or (length(u) between 12 and 300 and u ~* '^https://[a-z0-9.-]+\.[a-z]{2,}(/[^\s]*)?$')
$$;

alter table public.partner_org
  add column about text check (about is null or length(about) <= 1000),
  add column website text check (app.is_web_link(website)),
  add column maps_link text check (app.is_maps_link(maps_link));
alter table public.partner_contact add column maps_link text check (app.is_maps_link(maps_link));
alter table public.staff_detail add column maps_link text check (app.is_maps_link(maps_link));
alter table public.batch
  add column location text check (location is null or length(location) <= 300),
  add column location_maps_link text check (app.is_maps_link(location_maps_link));
alter table public.programme
  add column about text check (about is null or length(about) <= 1500),
  add column website text check (app.is_web_link(website));

-- ---------------------------------------------------------------- setters

create function public.set_partner_links(p_partner uuid, p_about text, p_website text, p_maps text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.manages_partner(p_partner) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.partner_org set about = nullif(trim(p_about), ''), website = nullif(trim(p_website), ''),
    maps_link = nullif(trim(p_maps), ''), updated_at = now() where id = p_partner;
  perform app.audit('set_partner_links', 'partner_org', p_partner::text, null,
    jsonb_build_object('website', nullif(trim(p_website), ''), 'maps', nullif(trim(p_maps), '') is not null));
end $$;

create function public.set_contact_maps(p_contact uuid, p_maps text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_partner uuid;
begin
  select partner_id into v_partner from public.partner_contact where id = p_contact and active;
  if not found or not app.manages_partner(v_partner) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.partner_contact set maps_link = nullif(trim(p_maps), ''), updated_at = now() where id = p_contact;
  perform app.audit('set_contact_maps', 'partner_contact', p_contact::text, null, null);
end $$;

-- Same people who may edit the person with save_staff.
create function public.set_staff_maps(p_profile uuid, p_maps text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.profile;
begin
  select * into p from public.profile where id = p_profile;
  if not found or p.role = 'student' then raise exception 'not allowed' using errcode = '42501'; end if;
  if app.is_staff() then
    if app.my_role() = 'ops' and p.role in ('ops','super_admin') and p.id <> app.me() then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  elsif not (p.role in ('teacher','partner') and p.partner_id is not null and p.partner_id <> app.tqc_org()
             and app.manages_partner(p.partner_id)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.staff_detail (profile_id, maps_link, updated_by) values (p_profile, nullif(trim(p_maps), ''), app.me())
  on conflict (profile_id) do update set maps_link = excluded.maps_link, updated_at = now(), updated_by = app.me();
  perform app.audit('set_staff_maps', 'profile', p_profile::text, null, null);
end $$;

create function public.set_batch_location(p_batch uuid, p_location text, p_maps text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.manages_partner(app.batch_partner(p_batch)) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.batch set location = nullif(trim(p_location), ''), location_maps_link = nullif(trim(p_maps), ''),
    updated_at = now() where id = p_batch;
  perform app.audit('set_batch_location', 'batch', p_batch::text, null, jsonb_build_object('location', nullif(trim(p_location), '')));
end $$;

create function public.set_programme_about(p_programme uuid, p_about text, p_website text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.programme set about = nullif(trim(p_about), ''), website = nullif(trim(p_website), ''), updated_at = now()
   where id = p_programme;
  perform app.audit('set_programme_about', 'programme', p_programme::text, null, jsonb_build_object('website', nullif(trim(p_website), '')));
end $$;

-- ---------------------------------------------------------------- reading the Maps links
-- Same visibility as partner_contacts() and staff_details(), which stay as they are.

create function public.contact_maps(p_partner uuid) returns table (id uuid, maps_link text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.maps_link from public.partner_contact c
   where c.partner_id = p_partner and c.active and c.maps_link is not null
     and (app.is_staff() or app.my_role() = 'placement' or (app.my_role() = 'partner' and app.my_partner() = p_partner))
$$;

create function public.staff_maps(p_ids uuid[]) returns table (profile_id uuid, maps_link text)
language sql stable security definer set search_path = '' as $$
  select d.profile_id, d.maps_link from public.staff_detail d
   where d.profile_id = any(p_ids) and d.maps_link is not null and app.can_see_staff_detail(d.profile_id)
$$;

revoke all on function public.set_partner_links(uuid, text, text, text), public.set_contact_maps(uuid, text),
  public.set_staff_maps(uuid, text), public.set_batch_location(uuid, text, text),
  public.set_programme_about(uuid, text, text), public.contact_maps(uuid), public.staff_maps(uuid[]) from public, anon;
grant execute on function public.set_partner_links(uuid, text, text, text), public.set_contact_maps(uuid, text),
  public.set_staff_maps(uuid, text), public.set_batch_location(uuid, text, text),
  public.set_programme_about(uuid, text, text), public.contact_maps(uuid), public.staff_maps(uuid[]) to authenticated;
