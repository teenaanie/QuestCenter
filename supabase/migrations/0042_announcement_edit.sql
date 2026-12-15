-- 0042: whoever can post an announcement can also edit or remove it.
-- Removing hides it (kept for the audit trail); editing can optionally alert students again.

alter table public.announcement add column edited_at timestamptz, add column removed_at timestamptz;

drop policy read_announcement on public.announcement;
create policy read_announcement on public.announcement for select to authenticated
  using (removed_at is null and app.can_see_batch(batch_id));

create function public.edit_announcement(p_announcement uuid, p_title text, p_body text, p_notify boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.announcement;
begin
  select * into a from public.announcement where id = p_announcement and removed_at is null;
  if not found or not app.can_edit_batch(a.batch_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.announcement set title = trim(p_title), body = nullif(trim(p_body), ''), edited_at = now() where id = a.id;
  if p_notify then
    perform app.notify_batch_students(a.batch_id, 'announcement', 'Updated: ' || left(trim(p_title), 110), left(nullif(trim(p_body), ''), 200), '/student/batch');
  end if;
  perform app.audit('edit_announcement', 'batch', a.batch_id::text,
    jsonb_build_object('announcement', a.id, 'title', a.title, 'body', a.body),
    jsonb_build_object('announcement', a.id, 'title', trim(p_title), 'notified', p_notify));
end $$;

create function public.remove_announcement(p_announcement uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.announcement;
begin
  select * into a from public.announcement where id = p_announcement and removed_at is null;
  if not found or not app.can_edit_batch(a.batch_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.announcement set removed_at = now() where id = a.id;
  perform app.audit('remove_announcement', 'batch', a.batch_id::text,
    jsonb_build_object('announcement', a.id, 'title', a.title, 'body', a.body), null);
end $$;

revoke all on function public.edit_announcement(uuid, text, text, boolean), public.remove_announcement(uuid) from public, anon;
grant execute on function public.edit_announcement(uuid, text, text, boolean), public.remove_announcement(uuid) to authenticated;
