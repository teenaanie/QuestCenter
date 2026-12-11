-- 0017: indexes for the foreign keys that pages and checks look up often
-- (Supabase performance advisor). "Who created this" columns are left out.
create index if not exists batch_programme_idx            on public.batch (programme_id);
create index if not exists feedback_form_batch_idx        on public.feedback_form (batch_id);
create index if not exists feedback_response_student_idx  on public.feedback_response (student_id);
create index if not exists learning_plan_student_idx      on public.learning_plan (student_id);
create index if not exists plan_progress_unit_idx         on public.plan_progress (unit_id);
create index if not exists plan_break_partner_idx         on public.plan_break (partner_id);
create index if not exists plan_break_student_idx         on public.plan_break (student_id);
create index if not exists partner_teacher_teacher_idx    on public.partner_teacher (teacher_id);
create index if not exists profile_email_profile_idx      on public.profile_email (profile_id);
create index if not exists support_request_assigned_idx   on public.support_request (assigned_to);
create index if not exists support_request_about_idx      on public.support_request (about_teacher_id);
create index if not exists enrolment_ready_by_idx         on public.enrolment (ready_by);
