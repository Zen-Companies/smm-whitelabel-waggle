-- Know the business faster (10 Dec): business_listings (the Google search and website read per
-- brand) and the two new found-fact sources. Members read their own brand's row only; nobody
-- writes it from the browser; AI-assistant tokens and anonymous visitors see nothing; Google's
-- call cap and the place-id rule hold in the database too; a purged brand's row goes. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (id, email) values
  ('a9000000-0000-4000-8000-000000000001', 'owner-a9@test.local'),
  ('b9000000-0000-4000-8000-000000000001', 'owner-b9@test.local');
insert into public.tenants (id, name) values
  ('a9100000-0000-4000-8000-000000000001', 'Listing A'),
  ('b9100000-0000-4000-8000-000000000001', 'Listing B');
insert into public.tenant_members (tenant_id, user_id) values
  ('a9100000-0000-4000-8000-000000000001', 'a9000000-0000-4000-8000-000000000001'),
  ('b9100000-0000-4000-8000-000000000001', 'b9000000-0000-4000-8000-000000000001');

insert into public.business_listings (tenant_id, state, candidates, pending_facts) values
  ('a9100000-0000-4000-8000-000000000001', 'asking', '[{"placeId":"p1"}]', '{hours,phone}');
insert into public.business_listings (tenant_id, state, skip_reason) values
  ('b9100000-0000-4000-8000-000000000001', 'skipped', 'online_only');

-- Shape.
select throws_ok($$ update public.business_listings set text_searches = 3
  where tenant_id = 'a9100000-0000-4000-8000-000000000001' $$,
  '23514', null, 'at most 2 searches (1 + Search again)');
select throws_ok($$ update public.business_listings set details_calls = 3
  where tenant_id = 'a9100000-0000-4000-8000-000000000001' $$,
  '23514', null, 'at most 2 Place Details calls');
select throws_ok($$ update public.business_listings set place_id = 'p1'
  where tenant_id = 'a9100000-0000-4000-8000-000000000001' $$,
  '23514', null, 'the place id is kept only after Yes');
select throws_ok($$ update public.business_listings set state = 'skipped'
  where tenant_id = 'a9100000-0000-4000-8000-000000000001' $$,
  '23514', null, 'skipped says why');
select throws_ok($$ update public.business_listings set pending_facts = '{prices}'
  where tenant_id = 'a9100000-0000-4000-8000-000000000001' $$,
  '23514', null, 'pending Google facts are hours, address, phone or service');
select lives_ok($$ insert into public.kb_entries (tenant_id, title, content, needs_check, found_source, found_url)
  values ('a9100000-0000-4000-8000-000000000001', 'Prices', 'Loaf: 220', true, 'website', 'https://sunny.example.com/prices') $$,
  'website is a found-fact source');
select lives_ok($$ insert into public.kb_entries (tenant_id, title, content, found_source)
  values ('a9100000-0000-4000-8000-000000000001', 'Phone', '0917 555 0142', 'google_listing') $$,
  'google_listing is a found-fact source');
select throws_ok($$ insert into public.kb_entries (tenant_id, title, content, found_source)
  values ('a9100000-0000-4000-8000-000000000001', 'X', 'y', 'yelp') $$,
  '23514', null, 'other sources are refused');

-- The owner of A, in the browser.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"a9000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select results_eq($$ select count(*)::int from public.business_listings $$, array[1],
  'business_listings: only A''s');
select throws_ok($$ update public.business_listings set state = 'confirmed' $$, '42501', null,
  'cannot answer "Is this you?" from the browser (the server does, after its role check)');
select throws_ok($$ insert into public.business_listings (tenant_id)
  values ('a9100000-0000-4000-8000-000000000001') $$, '42501', null,
  'cannot add a listing row from the browser');
select throws_ok($$ update public.kb_entries set found_url = 'https://x.example.com' $$, '42501', null,
  'cannot set where a fact was found from the browser');

-- The same person through an AI assistant's token: nothing.
select set_config('request.jwt.claims',
  '{"sub":"a9000000-0000-4000-8000-000000000001","role":"authenticated","client_id":"client-1"}', true);
select is_empty($$ select tenant_id from public.business_listings $$, 'oauth token: no rows');

-- Anonymous visitors.
set local role anon;
select throws_ok($$ select * from public.business_listings $$, '42501', null,
  'anon cannot read business_listings');
reset role;

-- Not in the Realtime publication (hard rule 15).
select is_empty($$ select tablename from pg_publication_tables
  where pubname = 'supabase_realtime' and tablename = 'business_listings' $$,
  'business_listings is not published to Realtime');

-- A purged brand's row goes with it; the other brand's stays.
update public.tenants set offboarded_at = now(), purge_after = now(), purged_at = now()
  where id = 'a9100000-0000-4000-8000-000000000001';
select results_eq($$ select count(*)::int from public.business_listings
  where tenant_id in ('a9100000-0000-4000-8000-000000000001', 'b9100000-0000-4000-8000-000000000001') $$,
  array[1], 'purged: only the other brand''s row is left');

select * from finish();
rollback;
