-- 0027: anyone (except students) can set the Google Maps link on their own My profile.

create or replace function public.set_staff_maps(p_profile uuid, p_maps text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.profile;
begin
  select * into p from public.profile where id = p_profile;
  if not found or p.role = 'student' then raise exception 'not allowed' using errcode = '42501'; end if;
  if p.id = app.me() then
    null; -- anyone may set the Maps link on their own profile
  elsif app.is_staff() then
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
