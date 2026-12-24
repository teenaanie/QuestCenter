-- When the AI can't run because the Claude account is out of credit, or this
-- month's budget is used up, tell the founders and ops, so they can fix it.
-- Once per 12 hours per problem, however many students and teachers hit it.
-- Any signed-in user's failed AI call can raise it, so it takes no details
-- from the caller: only which of two known problems it is.
create function public.report_ai_problem(p_kind text) returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if app.me() is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_kind not in ('ai_credit', 'ai_cap') then
    raise exception 'Unknown AI problem.' using errcode = '22023';
  end if;
  if exists (select 1 from public.notification n
              where n.kind = p_kind and n.created_at > now() - interval '12 hours') then
    return 0;
  end if;
  insert into public.notification (profile_id, kind, title, body, link)
  select p.id, p_kind,
         case p_kind
           when 'ai_credit' then 'AI is paused: the Claude account is out of credit'
           else 'AI has reached this month''s budget' end,
         case p_kind
           when 'ai_credit' then 'Claude is refusing requests because the account balance is too low. Add credit at console.anthropic.com under Plans & Billing. Until then the tutor, interviews, translations and plan suggestions show a pause message.'
           else 'The monthly AI budget is used up, so the AI features are paused until next month or until the budget is raised in Settings.' end,
         case when p.role = 'super_admin' then '/admin/settings' else '/ops' end
    from public.profile p
   where p.role in ('super_admin', 'ops') and p.active;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke execute on function public.report_ai_problem(text) from public, anon;
grant execute on function public.report_ai_problem(text) to authenticated;
