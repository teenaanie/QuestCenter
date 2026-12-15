-- 0041: a batch can run several programmes (e.g. Data Analytics + English).
-- batch.programme_id stays as the main (first) programme so older reads keep working;
-- batch_programme holds the full ordered list. Modules follow that order.

create table public.batch_programme (
  batch_id     uuid not null references public.batch(id) on delete cascade,
  programme_id uuid not null references public.programme(id) on delete restrict,
  position     int  not null default 0,
  primary key (batch_id, programme_id)
);
create index batch_programme_programme_idx on public.batch_programme(programme_id);
alter table public.batch_programme enable row level security;
create policy read_batch_programme on public.batch_programme for select to authenticated using (app.can_see_batch(batch_id));

insert into public.batch_programme (batch_id, programme_id, position)
select id, programme_id, 0 from public.batch on conflict do nothing;

-- Whatever sets batch.programme_id (save_batch, seed, older paths) keeps it in the list, first.
create function app.batch_main_programme() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.programme_id is not distinct from old.programme_id then return new; end if;
  if not exists (select 1 from public.batch_programme where batch_id = new.id and programme_id = new.programme_id) then
    update public.batch_programme set position = position + 1 where batch_id = new.id;
    insert into public.batch_programme (batch_id, programme_id, position) values (new.id, new.programme_id, 0);
  end if;
  return new;
end $$;
create trigger batch_main_programme after insert or update of programme_id on public.batch
  for each row execute function app.batch_main_programme();

-- Sets the full list. The first one becomes the main programme.
create function public.set_batch_programmes(p_batch uuid, p_programmes uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_partner uuid; v_old uuid[]; i int;
begin
  select partner_id into v_partner from public.batch where id = p_batch;
  if v_partner is null or not app.manages_partner(v_partner) then raise exception 'not allowed' using errcode = '42501'; end if;
  if coalesce(array_length(p_programmes, 1), 0) = 0 then raise exception 'Choose at least one programme.' using errcode = 'P0001'; end if;
  if array_length(p_programmes, 1) > 6 then raise exception 'A batch can have up to 6 programmes.' using errcode = 'P0001'; end if;
  if (select count(*) from public.programme where id = any(p_programmes)) <> (select count(distinct x) from unnest(p_programmes) x) then
    raise exception 'One of those programmes no longer exists.' using errcode = 'P0001';
  end if;
  select array_agg(programme_id order by position) into v_old from public.batch_programme where batch_id = p_batch;
  if v_old is not distinct from p_programmes then return; end if;
  delete from public.batch_programme where batch_id = p_batch;
  for i in 1 .. array_length(p_programmes, 1) loop
    insert into public.batch_programme (batch_id, programme_id, position) values (p_batch, p_programmes[i], i - 1) on conflict do nothing;
  end loop;
  update public.batch set programme_id = p_programmes[1], updated_at = now() where id = p_batch;
  perform app.audit('set_batch_programmes', 'batch', p_batch::text, jsonb_build_object('programmes', v_old), jsonb_build_object('programmes', p_programmes));
end $$;
revoke all on function public.set_batch_programmes(uuid, uuid[]) from public, anon;
grant execute on function public.set_batch_programmes(uuid, uuid[]) to authenticated;

-- Certificate check page and join page name every programme.
create or replace function public.verify_certificate(p_code text)
returns table (student_name text, programme text, batch text, starts_on date, completed_on date, issued_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.full_name,
         (select string_agg(g.title, ' + ' order by bp.position) from public.batch_programme bp join public.programme g on g.id = bp.programme_id where bp.batch_id = b.id),
         b.name, b.starts_on, e.ended_on, c.issued_at
    from public.certificate c
    join public.enrolment e on e.id = c.enrolment_id
    join public.profile p on p.id = e.student_id
    join public.batch b on b.id = e.batch_id
   where c.code = upper(trim(p_code)) and c.revoked_at is null and e.status = 'completed'
$$;

create or replace function public.join_info(p_code text)
returns table (batch text, partner text, programme text, open boolean)
language sql stable security definer set search_path = '' as $$
  select b.name, p.name,
         (select string_agg(g.title, ' + ' order by bp.position) from public.batch_programme bp join public.programme g on g.id = bp.programme_id where bp.batch_id = b.id),
         j.active and not b.archived and b.ends_on >= current_date
    from public.batch_join j join public.batch b on b.id = j.batch_id
    join public.partner_org p on p.id = b.partner_id
   where j.code = lower(trim(p_code))
$$;

-- A programme can't be retired while a running batch uses it, main or not.
create or replace function public.save_programme(p_programme uuid, p_code text, p_title text, p_hours int, p_modules jsonb, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_programme;
begin
  if not app.is_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_modules) <> 'array' or jsonb_array_length(p_modules) > 60 then raise exception 'bad modules' using errcode = '22023'; end if;
  if p_programme is null then
    insert into public.programme (code, title, hours, modules) values (upper(trim(p_code)), trim(p_title), p_hours, p_modules) returning id into v_id;
  else
    if not p_active and exists (select 1 from public.batch_programme bp join public.batch b on b.id = bp.batch_id where bp.programme_id = p_programme and not b.archived and b.ends_on >= current_date) then
      raise exception 'Running batches use this programme. It can be retired once they end.' using errcode = 'P0001';
    end if;
    update public.programme set code = upper(trim(p_code)), title = trim(p_title), hours = p_hours, modules = p_modules,
      active = p_active, updated_at = now() where id = p_programme;
  end if;
  perform app.audit('save_programme', 'programme', v_id::text, null, jsonb_build_object('code', upper(trim(p_code)), 'active', p_active));
  return v_id;
end $$;

