-- Set up with your AI (30 Nov): setup_items ("to check" items an AI or a paste wrote) and
-- voice_profiles. Members read their own brand's rows only; nobody writes them from the browser
-- (the server does, after its role check); AI-assistant tokens see nothing; anonymous visitors
-- nothing; a purged brand's rows go. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (id, email) values
  ('a7000000-0000-4000-8000-000000000001', 'owner-a7@test.local'),
  ('b7000000-0000-4000-8000-000000000001', 'owner-b7@test.local');
insert into public.tenants (id, name) values
  ('a7100000-0000-4000-8000-000000000001', 'AI setup A'),
  ('b7100000-0000-4000-8000-000000000001', 'AI setup B');
insert into public.tenant_members (tenant_id, user_id) values
  ('a7100000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-000000000001'),
  ('b7100000-0000-4000-8000-000000000001', 'b7000000-0000-4000-8000-000000000001');

insert into public.setup_items (tenant_id, kind, title, content, source, client_name) values
  ('a7100000-0000-4000-8000-000000000001', 'answer', 'Parking A?', 'Yes', 'assistant', 'Claude'),
  ('b7100000-0000-4000-8000-000000000001', 'answer', 'Parking B?', 'No', 'paste', null);
insert into public.setup_items (tenant_id, kind, field, title, content, source) values
  ('a7100000-0000-4000-8000-000000000001', 'business', 'hours', 'Hours', '7-6', 'assistant');
insert into public.voice_profiles (tenant_id, tone, examples) values
  ('a7100000-0000-4000-8000-000000000001', 'Warm A', '[{"question":"q","reply":"r"}]'),
  ('b7100000-0000-4000-8000-000000000001', 'Warm B', '[]');

-- Shape: a business item needs its field; a voice item needs examples.
select throws_ok($$ insert into public.setup_items (tenant_id, kind, title, source)
  values ('a7100000-0000-4000-8000-000000000001', 'business', 'Hours', 'assistant') $$,
  '23514', null, 'a business item needs a field');
select throws_ok($$ insert into public.setup_items (tenant_id, kind, title, source)
  values ('a7100000-0000-4000-8000-000000000001', 'voice', 'Your voice', 'assistant') $$,
  '23514', null, 'a voice item needs its examples');
select throws_ok($$ insert into public.setup_items (tenant_id, kind, title, source, status)
  values ('a7100000-0000-4000-8000-000000000001', 'answer', 'Q', 'assistant', 'live') $$,
  '23514', null, 'status is to_check, confirmed or discarded');

-- The owner of A, in the browser.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"a7000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

select results_eq($$ select title from public.setup_items order by title $$,
  $$ values ('Hours'), ('Parking A?') $$, 'setup_items: only A');
select results_eq($$ select tone from public.voice_profiles $$, $$ values ('Warm A') $$,
  'voice_profiles: only A');
select throws_ok($$ insert into public.setup_items (tenant_id, kind, title, source)
  values ('a7100000-0000-4000-8000-000000000001', 'answer', 'Q', 'assistant') $$,
  '42501', null, 'cannot add a setup item from the browser (server only)');
select throws_ok($$ update public.setup_items set status = 'confirmed' $$, '42501', null,
  'cannot confirm setup items from the browser');
select throws_ok($$ delete from public.setup_items $$, '42501', null,
  'cannot delete setup items from the browser');
select throws_ok($$ insert into public.voice_profiles (tenant_id, tone)
  values ('a7100000-0000-4000-8000-000000000001', 'x') $$, '42501', null,
  'cannot write a voice profile from the browser');
select throws_ok($$ update public.voice_profiles set tone = 'x' $$, '42501', null,
  'cannot change a voice profile from the browser');

-- The same person through an AI assistant's token: nothing (the MCP server reads as the server).
select set_config('request.jwt.claims',
  '{"sub":"a7000000-0000-4000-8000-000000000001","role":"authenticated","client_id":"client-1"}', true);
select is_empty($$ select id from public.setup_items $$, 'oauth token: no setup items');
select is_empty($$ select tenant_id from public.voice_profiles $$, 'oauth token: no voice profile');

-- Anonymous visitors.
set local role anon;
select throws_ok($$ select * from public.setup_items $$, '42501', null, 'anon cannot read setup_items');
select throws_ok($$ select * from public.voice_profiles $$, '42501', null, 'anon cannot read voice_profiles');
reset role;

-- Not in the Realtime publication (hard rule 15: the live page polls).
select is_empty($$ select tablename from pg_publication_tables
  where pubname = 'supabase_realtime' and tablename in ('setup_items', 'voice_profiles') $$,
  'setup_items and voice_profiles are not published to Realtime');

-- A purged brand's items and voice go with it; the other brand's stay.
update public.tenants set offboarded_at = now(), purge_after = now(), purged_at = now()
  where id = 'a7100000-0000-4000-8000-000000000001';
select results_eq($$ select count(*)::int from public.setup_items
  where tenant_id = 'a7100000-0000-4000-8000-000000000001' $$, array[0], 'purged: setup items gone');
select results_eq($$ select count(*)::int from public.voice_profiles
  where tenant_id = 'a7100000-0000-4000-8000-000000000001' $$, array[0], 'purged: voice gone');

select * from finish();
rollback;
