-- Teach Waggle → Automations, part 3 (10 Dec): automation_holds (which automations Waggle
-- switched off, and why), tenants.automations_paused and menu_photo_path, and
-- social_accounts.automations_held. Members read their own brand's holds only; nobody writes
-- them from the browser (the server does, after its role check); AI-assistant tokens and
-- anonymous visitors see nothing; owners can't flip the new columns; a purged brand's holds and
-- menu photo go. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into auth.users (id, email) values
  ('a8000000-0000-4000-8000-000000000001', 'owner-a8@test.local'),
  ('b8000000-0000-4000-8000-000000000001', 'owner-b8@test.local');
insert into public.tenants (id, name, menu_photo_path) values
  ('a8100000-0000-4000-8000-000000000001', 'Holds A', 'menus/a/menu.jpg'),
  ('b8100000-0000-4000-8000-000000000001', 'Holds B', null);
insert into public.tenant_members (tenant_id, user_id) values
  ('a8100000-0000-4000-8000-000000000001', 'a8000000-0000-4000-8000-000000000001'),
  ('b8100000-0000-4000-8000-000000000001', 'b8000000-0000-4000-8000-000000000001');
insert into public.social_accounts (id, tenant_id, zernio_account_id, platform, status) values
  ('a8200000-0000-4000-8000-000000000001', 'a8100000-0000-4000-8000-000000000001', 'z_a8', 'instagram', 'active');

insert into public.automation_holds (tenant_id, kind, automation_id, reason, social_account_id) values
  ('a8100000-0000-4000-8000-000000000001', 'comment', 'ca_a', 'disconnected', 'a8200000-0000-4000-8000-000000000001');
insert into public.automation_holds (tenant_id, kind, automation_id, reason, fact, fact_value) values
  ('a8100000-0000-4000-8000-000000000001', 'comment', 'ca_a', 'fact_removed', 'booking', 'x.com/book'),
  ('a8100000-0000-4000-8000-000000000001', 'comment', 'ca_a', 'fact_removed', 'menu_photo', 'https://s/m.jpg');
insert into public.automation_holds (tenant_id, kind, automation_id, reason) values
  ('b8100000-0000-4000-8000-000000000001', 'flow', 'wf_b', 'paused');

-- Shape.
select throws_ok($$ insert into public.automation_holds (tenant_id, kind, automation_id, reason)
  values ('a8100000-0000-4000-8000-000000000001', 'comment', 'ca_x', 'disconnected') $$,
  '23514', null, 'a disconnected hold names its account');
select throws_ok($$ insert into public.automation_holds (tenant_id, kind, automation_id, reason)
  values ('a8100000-0000-4000-8000-000000000001', 'comment', 'ca_x', 'fact_removed') $$,
  '23514', null, 'a removed-fact hold names its fact');
select throws_ok($$ insert into public.automation_holds (tenant_id, kind, automation_id, reason)
  values ('a8100000-0000-4000-8000-000000000001', 'webhook', 'ca_x', 'paused') $$,
  '23514', null, 'kind is comment, flow or sequence');
select throws_ok($$ insert into public.automation_holds (tenant_id, kind, automation_id, reason)
  values ('b8100000-0000-4000-8000-000000000001', 'flow', 'wf_b', 'paused') $$,
  '23505', null, 'one hold per automation and reason');
select is((select automations_paused from public.tenants
  where id = 'a8100000-0000-4000-8000-000000000001'), false, 'automations_paused starts off');
select is((select automations_held from public.social_accounts
  where id = 'a8200000-0000-4000-8000-000000000001'), false, 'automations_held starts off');

-- The owner of A, in the browser.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"a8000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

select results_eq($$ select count(*)::int from public.automation_holds $$, array[3],
  'automation_holds: only A''s');
select throws_ok($$ insert into public.automation_holds (tenant_id, kind, automation_id, reason)
  values ('a8100000-0000-4000-8000-000000000001', 'comment', 'ca_y', 'paused') $$,
  '42501', null, 'cannot add a hold from the browser');
select throws_ok($$ delete from public.automation_holds $$, '42501', null,
  'cannot lift holds from the browser');
select throws_ok($$ update public.tenants set automations_paused = true
  where id = 'a8100000-0000-4000-8000-000000000001' $$, '42501', null,
  'cannot pause automations from the browser (the server switches them in Zernio)');
select throws_ok($$ update public.tenants set menu_photo_path = 'x'
  where id = 'a8100000-0000-4000-8000-000000000001' $$, '42501', null,
  'cannot set the menu photo from the browser');
select throws_ok($$ update public.social_accounts set automations_held = true $$, '42501', null,
  'cannot mark an account''s automations from the browser');

-- The same person through an AI assistant's token: nothing.
select set_config('request.jwt.claims',
  '{"sub":"a8000000-0000-4000-8000-000000000001","role":"authenticated","client_id":"client-1"}', true);
select is_empty($$ select id from public.automation_holds $$, 'oauth token: no holds');

-- Anonymous visitors.
set local role anon;
select throws_ok($$ select * from public.automation_holds $$, '42501', null,
  'anon cannot read automation_holds');
reset role;

-- Not in the Realtime publication (hard rule 15: the page reads it on load).
select is_empty($$ select tablename from pg_publication_tables
  where pubname = 'supabase_realtime' and tablename = 'automation_holds' $$,
  'automation_holds is not published to Realtime');

-- The job step's index covers an account whose automations don't match its status.
select ok(exists (select 1 from pg_indexes where indexname = 'social_accounts_automations_to_sync'),
  'the job step''s index exists');

-- A purged brand's holds and menu photo go with it; the other brand's stay.
update public.tenants set offboarded_at = now(), purge_after = now(), purged_at = now()
  where id = 'a8100000-0000-4000-8000-000000000001';
select results_eq($$ select count(*)::int from public.automation_holds
  where tenant_id = 'a8100000-0000-4000-8000-000000000001' $$, array[0], 'purged: holds gone');
select is((select menu_photo_path from public.tenants
  where id = 'a8100000-0000-4000-8000-000000000001'), null, 'purged: menu photo gone');
select results_eq($$ select count(*)::int from public.automation_holds
  where tenant_id = 'b8100000-0000-4000-8000-000000000001' $$, array[1], 'the other brand keeps its hold');

select * from finish();
rollback;
