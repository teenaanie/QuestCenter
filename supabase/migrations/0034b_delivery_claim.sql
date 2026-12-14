-- The sender takes a batch of waiting alerts in one step, so two runs never
-- send the same alert twice. Only the server (service role) may call these.
create function public.claim_deliveries(p_limit int default 200)
returns table (id uuid, profile_id uuid, kind text, title text, body text, link text,
               email text, want_push boolean, want_email boolean)
language sql security definer set search_path = '' as $$
  with picked as (
    select n.id from public.notification n
     where n.delivered_at is null and n.created_at > now() - interval '6 hours'
     order by n.created_at
     limit least(greatest(p_limit, 1), 500)
     for update skip locked
  ), done as (
    update public.notification n set delivered_at = now()
      from picked where n.id = picked.id
    returning n.id, n.profile_id, n.kind, n.title, n.body, n.link
  )
  select d.id, d.profile_id, d.kind, d.title, d.body, d.link, p.email,
         coalesce(np.push, true), coalesce(np.email, true)
    from done d
    join public.profile p on p.id = d.profile_id and p.active
    left join public.notification_pref np on np.profile_id = d.profile_id
$$;

create function public.mark_delivered(p_pushed uuid[], p_emailed uuid[]) returns void
language sql security definer set search_path = '' as $$
  update public.notification set pushed_at = now() where id = any(p_pushed);
  update public.notification set emailed_at = now() where id = any(p_emailed);
$$;

revoke all on function public.claim_deliveries(int), public.mark_delivered(uuid[], uuid[]) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_deliveries(int), public.mark_delivered(uuid[], uuid[]) to service_role;
  end if;
end $$;
