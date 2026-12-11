-- 0003_tutor: TQC course content for the AI tutor, and students' tutor questions.
--
-- Course text (slides, notes, assignments) is stored here, not in the public
-- repository, because it is TQC's own material. Search uses Postgres full-text
-- search: simple, free, and good enough for a prototype's few hundred chunks.

create table public.content_chunk (
  id            uuid primary key default gen_random_uuid(),
  programme_id  uuid not null references public.programme(id) on delete cascade,
  module_title  text check (length(module_title) <= 160),
  source_title  text not null check (length(source_title) between 1 and 200),
  source_kind   text not null check (source_kind in ('slides','notes','assignment','notebook','curriculum','video')),
  -- Link a student can open (Drive view URL). Only works for people the file is shared with.
  source_url    text check (source_url ~ '^https://'),
  heading       text check (length(heading) <= 200),
  body          text not null check (length(body) between 1 and 6000),
  tsv           tsvector generated always as (
                  setweight(to_tsvector('english', coalesce(heading, '')), 'A') ||
                  setweight(to_tsvector('english', coalesce(module_title, '')), 'B') ||
                  setweight(to_tsvector('english', body), 'C')) stored,
  created_at    timestamptz not null default now()
);
create index content_chunk_tsv_idx on public.content_chunk using gin (tsv);
create index content_chunk_programme_idx on public.content_chunk(programme_id);

create table public.tutor_message (
  id           uuid primary key default gen_random_uuid(),
  student_id   uuid not null references public.profile(id) on delete cascade,
  question     text not null check (length(question) between 1 and 1000),
  answer       text not null check (length(answer) <= 8000),
  citations    jsonb not null default '[]'::jsonb,
  -- true when nothing in TQC material matched and the tutor used general knowledge.
  general      boolean not null default false,
  -- true when the question suggested distress; ops is alerted (PRD FR-SUP-7).
  flagged      boolean not null default false,
  created_at   timestamptz not null default now()
);
create index tutor_message_student_idx on public.tutor_message(student_id, created_at desc);

alter table public.content_chunk enable row level security;
alter table public.tutor_message enable row level security;

-- Course material: any active signed-in user. It holds no personal data.
create policy read_content on public.content_chunk for select to authenticated using (app.my_role() is not null);
create policy write_content on public.content_chunk for all to authenticated
  using (app.my_role() in ('ops','super_admin')) with check (app.my_role() in ('ops','super_admin'));

-- A student's tutor questions are private to them. Ops sees counts only (below).
create policy own_tutor on public.tutor_message for select to authenticated using (student_id = app.me());
create policy add_tutor on public.tutor_message for insert to authenticated
  with check (student_id = app.me() and app.my_role() = 'student');

revoke all on all tables in schema public from anon;

-- Ranked search over one programme's material. Words are OR-ed so a question
-- like "how do I find the average" still matches a slide titled "Mean".
create function public.search_content(p_programme uuid, p_query text, p_limit int default 5)
returns table (id uuid, module_title text, source_title text, source_kind text, source_url text,
               heading text, body text, rank real)
language sql stable security invoker set search_path = '' as $$
  with q as (
    select to_tsquery('english', string_agg(lexeme, ' | ')) as tsq
    from unnest(tsvector_to_array(to_tsvector('english', left(p_query, 500)))) as lexeme
  )
  select c.id, c.module_title, c.source_title, c.source_kind, c.source_url, c.heading, c.body,
         ts_rank_cd(c.tsv, q.tsq) as rank
  from public.content_chunk c, q
  where c.programme_id = p_programme and q.tsq is not null and c.tsv @@ q.tsq
  order by rank desc
  limit least(greatest(p_limit, 1), 8)
$$;
revoke all on function public.search_content(uuid, text, int) from public, anon;
grant execute on function public.search_content(uuid, text, int) to authenticated;

-- Tutor use for dashboards: counts only, never the questions.
create function public.tutor_usage(p_since date)
returns table (batch_id uuid, questions bigint, students bigint, general_answers bigint, flagged bigint)
language sql stable security definer set search_path = '' as $$
  select e.batch_id, count(*), count(distinct t.student_id),
         count(*) filter (where t.general), count(*) filter (where t.flagged)
  from public.tutor_message t
  join public.enrolment e on e.student_id = t.student_id and e.status = 'active'
  where t.created_at >= p_since and app.can_see_batch(e.batch_id) and app.my_role() <> 'student'
  group by e.batch_id
$$;
revoke all on function public.tutor_usage(date) from public, anon;
grant execute on function public.tutor_usage(date) to authenticated;

insert into public.app_setting (key, value) values
  ('ai.model.tutor', '"claude-haiku-5-5"'),
  ('tutor.daily_question_cap', '30')
on conflict (key) do nothing;
