-- Your day with Waggle (17 Dec): what an owner showed Waggle and the day made from it. Server only;
-- × takes exactly the facts that came from that thing; a purged brand keeps nothing. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into auth.users (id, email) values
  ('a7000000-0000-4000-8000-000000000001', 'owner-a7@test.local');
insert into public.tenants (id, name) values
  ('a7100000-0000-4000-8000-000000000001', 'Day A'),
  ('b7100000-0000-4000-8000-000000000001', 'Day B');
insert into public.tenant_members (tenant_id, user_id) values
  ('a7100000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-000000000001');
insert into public.day_things (id, tenant_id, kind, label, state) values
  ('a7200000-0000-4000-8000-000000000001', 'a7100000-0000-4000-8000-000000000001', 'link', 'sweetbee.example.com', 'read'),
  ('a7200000-0000-4000-8000-000000000002', 'a7100000-0000-4000-8000-000000000001', 'words', 'Pickup only', 'read'),
  ('b7200000-0000-4000-8000-000000000001', 'b7100000-0000-4000-8000-000000000001', 'words', 'Open daily', 'read');
insert into public.kb_entries (tenant_id, title, content, day_thing_id) values
  ('a7100000-0000-4000-8000-000000000001', 'Prices', 'Cake: $45', 'a7200000-0000-4000-8000-000000000001'),
  ('a7100000-0000-4000-8000-000000000001', 'Pickup', 'Pickup only', 'a7200000-0000-4000-8000-000000000002'),
  ('a7100000-0000-4000-8000-000000000001', 'Parking', 'Behind the shop', null);
insert into public.day_previews (tenant_id, weekday) values
  ('a7100000-0000-4000-8000-000000000001', 6), ('b7100000-0000-4000-8000-000000000001', 0);
insert into public.day_lines (tenant_id, slot, channel, question) values
  ('a7100000-0000-4000-8000-000000000001', 'morning', 'message', 'Do you do cakes?'),
  ('b7100000-0000-4000-8000-000000000001', 'morning', 'message', 'Are you open?');

-- Shape.
select throws_ok($$ update public.day_things set kind = 'voice' $$, '23514', null,
  'links, words, photos, files and an AI''s answer, nothing else');
select lives_ok($$ insert into public.day_things (tenant_id, kind, label, state)
  values ('b7100000-0000-4000-8000-000000000001', 'ai', 'x', 'read') $$, 'an AI''s answer is a thing');
delete from public.day_things where kind = 'ai';
select results_eq($$ select count(*)::int from unnest((select allowed_mime_types from storage.buckets
  where id = 'day-files')) t where t not like 'image/%' $$, array[4],
  'day-files: PDF, Word, Excel and CSV besides pictures');
select throws_ok($$ update public.day_things set items = 11 $$, '23514', null, 'at most 10 at once');
select throws_ok($$ update public.day_previews set weekday = 7 $$, '23514', null, 'a real weekday');
select throws_ok($$ insert into public.day_lines (tenant_id, slot, channel, question)
  values ('a7100000-0000-4000-8000-000000000001', 'morning', 'comment', 'x') $$,
  '23505', null, 'one line per time of day');

-- × removes the thing and exactly its facts.
delete from public.day_things where id = 'a7200000-0000-4000-8000-000000000001';
select results_eq($$ select title from public.kb_entries
  where tenant_id = 'a7100000-0000-4000-8000-000000000001' order by title $$,
  array['Parking', 'Pickup'], 'only the removed thing''s facts go');

-- The files' bucket.
select results_eq($$ select public from storage.buckets where id = 'day-files' $$, array[false],
  'day-files is private');
select results_eq($$ select file_size_limit::int from storage.buckets where id = 'day-files' $$,
  array[10485760], 'day-files takes up to 10 MB');

-- Not published to Realtime (hard rule 15).
select is_empty($$ select tablename from pg_publication_tables
  where pubname = 'supabase_realtime' and tablename like 'day\_%' $$, 'not in Realtime');

-- The owner in the browser: nothing, read or write.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"a7000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select * from public.day_things $$, '42501', null, 'browser: no day_things');
select throws_ok($$ select * from public.day_previews $$, '42501', null, 'browser: no day_previews');
select throws_ok($$ select * from public.day_lines $$, '42501', null, 'browser: no day_lines');
select throws_ok($$ update public.kb_entries set day_thing_id = null $$, '42501', null,
  'browser: cannot move a fact to another thing');
select is_empty($$ select id from storage.objects where bucket_id = 'day-files' $$,
  'browser: no files');

set local role anon;
select throws_ok($$ select * from public.day_things $$, '42501', null, 'anon: no day_things');
reset role;

-- A purged brand keeps nothing; the other brand's day stays.
update public.tenants set offboarded_at = now(), purge_after = now(), purged_at = now()
  where id = 'a7100000-0000-4000-8000-000000000001';
select results_eq($$ select count(*)::int from public.day_things
  where tenant_id in ('a7100000-0000-4000-8000-000000000001', 'b7100000-0000-4000-8000-000000000001') $$,
  array[1], 'purged: its things are gone');
select results_eq($$ select count(*)::int from public.day_previews
  where tenant_id in ('a7100000-0000-4000-8000-000000000001', 'b7100000-0000-4000-8000-000000000001') $$,
  array[1], 'purged: its day is gone');
select results_eq($$ select count(*)::int from public.day_lines
  where tenant_id in ('a7100000-0000-4000-8000-000000000001', 'b7100000-0000-4000-8000-000000000001') $$,
  array[1], 'purged: its lines are gone');

select * from finish();
rollback;
