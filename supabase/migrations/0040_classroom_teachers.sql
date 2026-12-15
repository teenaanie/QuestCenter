-- 0040: the class's teachers and co-teachers in Google Classroom, copied at
-- each sync, so the Classroom page can offer to add them to the batch.
create table public.classroom_teacher (
  batch_id   uuid not null references public.batch(id) on delete cascade,
  email      text not null check (length(email) <= 254),
  name       text check (length(name) <= 200),
  seen_at    timestamptz not null default now(),
  primary key (batch_id, email)
);
alter table public.classroom_teacher enable row level security;
create policy see_classroom_teacher on public.classroom_teacher for select to authenticated using (app.can_edit_batch(batch_id));

-- Each Classroom teacher and how they match QuestConnect:
--   on_batch     already teaches this batch
--   available    a teacher who can be added (the partner's own, or a linked TQC teacher)
--   tqc_unlinked a TQC teacher not yet linked to this partner (a founder or ops can link and add)
--   other_partner a teacher of another partner
--   other_role   in QuestConnect with another role (e.g. a founder)
--   inactive     switched off
--   new          not in QuestConnect yet
create or replace function public.classroom_teacher_status(p_batch uuid)
returns table (email text, name text, profile_id uuid, full_name text, status text)
language sql stable security definer set search_path = '' as $$
  with ct as (select c.email, c.name from public.classroom_teacher c where c.batch_id = p_batch and app.can_edit_batch(p_batch)),
  m as (
    select ct.email, ct.name,
           coalesce((select p.id from public.profile p where lower(p.email) = lower(ct.email)),
                    (select pe.profile_id from public.profile_email pe where lower(pe.email) = lower(ct.email) limit 1)) as pid
      from ct
  )
  select m.email, m.name, p.id, p.full_name,
    case
      when p.id is null then 'new'
      when exists (select 1 from public.batch_teacher bt where bt.batch_id = p_batch and bt.teacher_id = p.id) then 'on_batch'
      when not p.active then 'inactive'
      when p.role <> 'teacher' then 'other_role'
      when app.teacher_available(p_batch, p.id) then 'available'
      when app.is_tqc_teacher(p.id) then 'tqc_unlinked'
      else 'other_partner'
    end
  from m left join public.profile p on p.id = m.pid
  order by 2 nulls last, 1
$$;
revoke all on function public.classroom_teacher_status(uuid) from public, anon;
grant execute on function public.classroom_teacher_status(uuid) to authenticated;
