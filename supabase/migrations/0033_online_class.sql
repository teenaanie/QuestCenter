-- Online classes (PRD D55): a batch's online class link (usually Google Meet),
-- which class times are online, and what the Meet attendance check needs.

alter table public.batch add column online_url text
  check (online_url ~ '^https://[^\s]+$' and length(online_url) <= 300);
alter table public.batch_class_slot add column online boolean not null default false;

-- save_batch keeps the "online" mark on each class time it saves.
do $$
declare def text; old_ins text := 'insert into public.batch_class_slot (batch_id, weekday, start_time, end_time)
      values (v_id, (s->>''weekday'')::int, (s->>''start'')::time, (s->>''end'')::time);';
begin
  def := pg_get_functiondef('public.save_batch(uuid,uuid,uuid,text,date,date,text,text,jsonb,timestamptz)'::regprocedure);
  if position(old_ins in def) = 0 then raise exception 'save_batch changed: update migration 0033'; end if;
  def := replace(def, old_ins, 'insert into public.batch_class_slot (batch_id, weekday, start_time, end_time, online)
      values (v_id, (s->>''weekday'')::int, (s->>''start'')::time, (s->>''end'')::time, coalesce((s->>''online'')::boolean, false));');
  def := replace(def, $q$string_agg(weekday || ' ' || start_time || '-' || end_time, ','$q$,
                      $q$string_agg(weekday || ' ' || start_time || '-' || end_time || case when online then ' online' else '' end, ','$q$);
  execute def;
end $$;

-- Teachers of the batch, its partner's admins, ops and founders set the link.
create function public.set_batch_online(p_batch uuid, p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text; v_new text := nullif(trim(p_url), '');
begin
  if not app.can_edit_batch(p_batch) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_new is not null and (v_new !~ '^https://[^\s]+$' or length(v_new) > 300) then
    raise exception 'Paste the full online class link, starting https:// (for example https://meet.google.com/abc-defg-hij).' using errcode = 'P0001';
  end if;
  select online_url into v_old from public.batch where id = p_batch for update;
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_old is not distinct from v_new then return; end if;
  update public.batch set online_url = v_new, updated_at = now() where id = p_batch;
  if v_new is not null then
    perform app.notify_batch_students(p_batch, 'batch_online', 'Your online class link changed', null, '/student/batch');
  end if;
  perform app.audit('set_batch_online', 'batch', p_batch::text, jsonb_build_object('online_url', v_old), jsonb_build_object('online_url', v_new));
end $$;
revoke all on function public.set_batch_online(uuid, text) from public, anon;
grant execute on function public.set_batch_online(uuid, text) to authenticated;

-- For the Meet attendance check (server only): the batch's active students and
-- the Google account each one signs in with, to match Meet participants.
create function public.batch_google_ids(p_batch uuid)
returns table (profile_id uuid, full_name text, email text, google_id text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name, p.email, i.provider_id
    from public.enrolment e
    join public.profile p on p.id = e.student_id
    left join auth.identities i on i.user_id = p.auth_user_id and i.provider = 'google'
   where e.batch_id = p_batch and e.status = 'active'
$$;
revoke all on function public.batch_google_ids(uuid) from public, anon, authenticated;
grant execute on function public.batch_google_ids(uuid) to service_role;
