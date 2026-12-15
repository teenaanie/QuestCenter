-- 0039: founders can look at the app as one student sees it (read-only).
-- Every start and stop is recorded in the audit log. Only a founder
-- (super_admin) may start it, and only for a student.
create or replace function public.log_view_as(p_student uuid, p_start boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if app.my_role() is distinct from 'super_admin' then
    raise exception 'Only a founder can view the app as a student.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profile where id = p_student and role = 'student') then
    raise exception 'That person is not a student.' using errcode = '22023';
  end if;
  insert into public.audit_event (actor_id, action, entity, entity_id, after)
  values (app.me(), case when p_start then 'view_as_start' else 'view_as_stop' end, 'profile', p_student::text, null);
end $$;
revoke all on function public.log_view_as(uuid, boolean) from public, anon;
grant execute on function public.log_view_as(uuid, boolean) to authenticated;
