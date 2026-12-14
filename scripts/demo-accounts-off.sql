-- Run before real students join (pilot): switches off every demo account and
-- blocks their sign-in. Also set NEXT_PUBLIC_DEMO_LOGIN=0 in Vercel.
update public.profile set active = false where email like '%@demo.thequestconnect.example';
update auth.users set banned_until = 'infinity' where email like '%@demo.thequestconnect.example';
