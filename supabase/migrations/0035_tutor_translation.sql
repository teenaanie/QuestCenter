-- Tutor answers in Hindi or Marathi (PRD D58). The English answer stays the
-- original; a translation is made on request and kept, so asking again is free.
alter table public.tutor_message add column translations jsonb not null default '{}'::jsonb
  check (jsonb_typeof(translations) = 'object');

-- Only the student who asked can store a translation of their own answer.
create function public.save_tutor_translation(p_message uuid, p_lang text, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_lang not in ('hi', 'mr') then raise exception 'Choose Hindi or Marathi.' using errcode = 'P0001'; end if;
  if p_text is null or length(p_text) not between 1 and 12000 then raise exception 'The translation is empty or too long.' using errcode = 'P0001'; end if;
  update public.tutor_message set translations = translations || jsonb_build_object(p_lang, p_text)
   where id = p_message and student_id = app.me();
  if not found then raise exception 'You can only translate your own answers.' using errcode = '42501'; end if;
end $$;
revoke execute on function public.save_tutor_translation(uuid, text, text) from public, anon;
grant execute on function public.save_tutor_translation(uuid, text, text) to authenticated;
