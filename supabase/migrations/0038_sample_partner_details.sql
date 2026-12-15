-- 0038: finish the sample/real split from 0037 on the live project.
--  * Panaah's About, website and map link were demo values (example.org); they
--    move to the Sample NGO partner and the real Panaah record is left blank.
--  * The demo batch's only assignments were the real Classroom ones moved in
--    0037, so it gets a few sample assignments (source 'sample') again.
-- On a fresh database (tests) nothing here matches, so it does nothing.
do $$
declare
  v_sample uuid := (select id from public.partner_org where name = 'Sample NGO' and is_sample);
  v_panaah uuid := (select id from public.partner_org where name = 'Panaah' and not is_sample);
  v_batch uuid := 'ab49c335-d443-42ee-b5bf-b6095f502031';
  v_cw uuid; r record; n int := 0;
begin
  if v_sample is null or v_panaah is null then return; end if;

  update public.partner_org s set about = replace(p.about, 'Panaah', 'Sample NGO'),
         website = 'https://example.org/sample-ngo', maps_link = p.maps_link
    from public.partner_org p
   where s.id = v_sample and p.id = v_panaah and p.website like '%example.org%';
  update public.partner_org set about = null, website = null, maps_link = null
   where id = v_panaah and website like '%example.org%';

  if exists (select 1 from public.batch where id = v_batch and is_sample)
     and not exists (select 1 from public.coursework where batch_id = v_batch) then
    for r in select * from (values
        ('Excel basics: clean a sales sheet', -40, 10),
        ('SQL: select and filter', -26, 20),
        ('Charts in Google Sheets', -12, 10),
        ('Mini project: city sales dashboard', 6, 50)) as t(title, due, pts)
    loop
      insert into public.coursework (batch_id, source, title, kind, due_at, max_points)
      values (v_batch, 'sample', r.title, 'assignment', now() + make_interval(days => r.due), r.pts)
      returning id into v_cw;
      n := n + 1;
      insert into public.submission (coursework_id, student_id, state, grade, late)
      select v_cw, e.student_id,
             case when r.due > 0 then 'assigned'
                  when (abs(hashtext(e.student_id::text || n)) % 10) < 1 then 'missing'
                  when (abs(hashtext(e.student_id::text || n)) % 10) < 3 then 'turned_in'
                  else 'returned' end,
             case when r.due <= 0 and (abs(hashtext(e.student_id::text || n)) % 10) >= 3
                  then round(r.pts * (0.55 + (abs(hashtext(e.student_id::text)) % 45) / 100.0)) end,
             r.due <= 0 and (abs(hashtext(e.student_id::text || n)) % 10) = 3
        from public.enrolment e where e.batch_id = v_batch and e.status = 'active';
    end loop;
  end if;
end $$;
