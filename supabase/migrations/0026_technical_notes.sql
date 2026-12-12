-- 0026: technical interview notes hold a pasted account of the interview
-- (testing feedback, 12 Dec), so they can be longer than 2,000 characters.
alter table public.interview_session drop constraint if exists interview_session_notes_check;
alter table public.interview_session add constraint interview_session_notes_check check (length(notes) <= 20000);
