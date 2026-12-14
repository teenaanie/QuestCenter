-- The app name is QuestConnect, not TheQuestConnect (PRD D54).
-- Rewrites the database functions whose messages 0030 renamed.
do $$
declare f record;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'app', 'private') and p.prosrc like '%TheQuestConnect%'
  loop
    execute replace(pg_get_functiondef(f.oid), 'TheQuestConnect', 'QuestConnect');
  end loop;
end $$;
