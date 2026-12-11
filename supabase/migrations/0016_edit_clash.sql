-- 0016: "someone else changed this" for the edit forms that didn't have it yet:
-- partner contacts, programmes, student details and feedback templates.
-- The action calls assert_unchanged() with the time the form was opened, just
-- before saving. Runs as the caller, so it only sees rows they can read.

alter table public.feedback_template add column updated_at timestamptz not null default now();

create or replace function public.save_feedback_template(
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
      questions = p_questions, sort = coalesce(p_sort, sort), active = p_active, updated_at = now() where id = p_template;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  end if;
  perform app.audit('save_feedback_template', 'feedback_template', v_id::text, null,
    jsonb_build_object('title', trim(p_title), 'active', p_active, 'questions', jsonb_array_length(p_questions)));
  return v_id;
end $$;

create function public.assert_unchanged(p_kind text, p_id uuid, p_seen timestamptz)
returns void language plpgsql stable security invoker set search_path = '' as $$
declare v_at timestamptz; v_what text;
begin
  if p_seen is null or p_id is null then return; end if;
  case p_kind
    when 'contact'   then select updated_at into v_at from public.partner_contact where id = p_id; v_what := 'contact';
    when 'programme' then select updated_at into v_at from public.programme where id = p_id; v_what := 'programme';
    when 'student'   then select updated_at into v_at from public.student_detail where profile_id = p_id; v_what := 'student''s details';
    when 'template'  then select updated_at into v_at from public.feedback_template where id = p_id; v_what := 'template';
    else raise exception 'unknown kind' using errcode = '22023';
  end case;
  -- Allow for the millisecond rounding of the time the page showed.
  if v_at is not null and v_at > p_seen + interval '1 millisecond' then
    raise exception 'Someone else changed this % at % since you opened it. Reload the page to see their change, then try again.',
      v_what, to_char(v_at at time zone 'Asia/Kolkata', 'HH24:MI') using errcode = 'P0001';
  end if;
end $$;
revoke all on function public.assert_unchanged(text, uuid, timestamptz) from public, anon;
grant execute on function public.assert_unchanged(text, uuid, timestamptz) to authenticated;
