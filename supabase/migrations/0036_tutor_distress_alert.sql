-- 0036_tutor_distress_alert: when a tutor message is saved as flagged (signs of
-- distress, caught by the wording check before any AI call, or by the AI),
-- founders and ops get an urgent alert at once. The question stays private to
-- the student (own_tutor policy); the alert only says who to check in with.

create or replace function app.on_tutor_flagged() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify_role(
    array['ops','super_admin']::public.app_role[],
    'support_urgent',
    'Urgent: a student may need help now',
    'A message to the AI tutor showed signs of distress. The student was shown the Tele-MANAS helpline (14416). Please check in with them today.',
    '/students/' || new.student_id || '/details');
  return new;
end $$;

create trigger tutor_flagged_alert
  after insert on public.tutor_message
  for each row when (new.flagged)
  execute function app.on_tutor_flagged();
