-- The app is renamed from Mera Safar to TheQuestConnect (PRD D54).
-- Rewrites every database function whose messages still say the old name,
-- keeping each function's latest definition and its grants.
do $$
declare f record;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'app', 'private') and p.prosrc like '%Mera Safar%'
  loop
    execute replace(pg_get_functiondef(f.oid), 'Mera Safar', 'TheQuestConnect');
  end loop;
end $$;
