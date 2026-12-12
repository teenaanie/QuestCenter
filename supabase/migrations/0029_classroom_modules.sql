-- 0029: Classroom topics ("modules") and materials (slides, notes, links),
-- copied read-only by the Classroom sync. Anyone who can see the batch,
-- its students included, can read them. Only the sync (service key) writes.

create table public.classroom_topic (
  batch_id    uuid not null references public.batch(id) on delete cascade,
  external_id text not null check (length(external_id) <= 40),
  name        text not null check (length(name) between 1 and 200),
  position    int not null default 0,
  primary key (batch_id, external_id)
);

alter table public.coursework add column topic_id text check (length(topic_id) <= 40);

create table public.classroom_material (
  id          uuid primary key default gen_random_uuid(),
  batch_id    uuid not null references public.batch(id) on delete cascade,
  external_id text not null check (length(external_id) <= 40),
  title       text not null check (length(title) between 1 and 200),
  description text check (length(description) <= 2000),
  topic_id    text check (length(topic_id) <= 40),
  link        text check (link ~ '^https://'),
  items       jsonb not null default '[]'::jsonb,
  created_at  timestamptz,
  synced_at   timestamptz not null default now(),
  unique (batch_id, external_id)
);

alter table public.classroom_topic enable row level security;
alter table public.classroom_material enable row level security;
create policy see_classroom_topic on public.classroom_topic for select to authenticated using (app.can_see_batch(batch_id));
create policy see_classroom_material on public.classroom_material for select to authenticated using (app.can_see_batch(batch_id));
revoke insert, update, delete, truncate on public.classroom_topic, public.classroom_material from anon, authenticated;
