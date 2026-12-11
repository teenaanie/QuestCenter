-- 0015: ops and founders edit the feedback template library from a screen.
-- Writes go through one audited function; direct table writes are closed.

drop policy write_template on public.feedback_template;

create function public.save_feedback_template(
  p_template uuid, p_title text, p_description text, p_questions jsonb, p_sort int default 100, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_template;
begin
  if app.my_role() not in ('ops','super_admin') then raise exception 'not allowed' using errcode = '42501'; end if;
  if length(trim(p_title)) not between 3 and 80 then raise exception 'Write a title of 3 to 80 characters.' using errcode = 'P0001'; end if;
  if not app.valid_questions(p_questions) then raise exception 'Those questions are not valid.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.feedback_template where lower(title) = lower(trim(p_title)) and id is distinct from p_template) then
    raise exception 'Another template already has that title.' using errcode = 'P0001';
  end if;
  if p_template is null then
    insert into public.feedback_template (title, description, questions, sort, active)
    values (trim(p_title), nullif(trim(p_description), ''), p_questions, coalesce(p_sort, 100), p_active) returning id into v_id;
  else
    update public.feedback_template set title = trim(p_title), description = nullif(trim(p_description), ''),
      questions = p_questions, sort = coalesce(p_sort, sort), active = p_active where id = p_template;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  end if;
  perform app.audit('save_feedback_template', 'feedback_template', v_id::text, null,
    jsonb_build_object('title', trim(p_title), 'active', p_active, 'questions', jsonb_array_length(p_questions)));
  return v_id;
end $$;

revoke all on function public.save_feedback_template(uuid, text, text, jsonb, int, boolean) from public, anon;
grant execute on function public.save_feedback_template(uuid, text, text, jsonb, int, boolean) to authenticated;
