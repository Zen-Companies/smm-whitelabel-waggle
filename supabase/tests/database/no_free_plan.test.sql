-- No Free plan for new sign-ups (approved 30 Nov): how an organization is classified. Every
-- organization made at the cutover keeps Free (the migration); a new one takes it from the Staff
-- switch, once, when it's made, and nothing passed in can turn it on. The switch is server-only.
-- Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

select ok((select relrowsecurity from pg_class where oid = 'public.signup_settings'::regclass),
  'signup_settings: RLS on');
select ok((select relrowsecurity from pg_class where oid = 'public.signup_settings_changes'::regclass),
  'signup_settings_changes: RLS on');

select is((select new_signups from public.signup_settings where id), 'free',
  'after the deploy new sign-ups start on Free again (Free is back, 1 Dec)');

-- Staff set the switch to "trial": a new organization has no Free plan, even if an insert asks.
update public.signup_settings set new_signups = 'trial' where id;
insert into public.organizations (id, name, free_plan)
  values ('f1000000-0000-4000-8000-000000000001', 'New café', true);
select is((select free_plan from public.organizations where id = 'f1000000-0000-4000-8000-000000000001'),
  false, 'a new organization has no Free plan (nothing passed in turns it on)');

-- Staff flip the switch back to Free: the next organization has Free, the earlier one keeps none.
update public.signup_settings set new_signups = 'free' where id;
insert into public.organizations (id, name)
  values ('f1000000-0000-4000-8000-000000000002', 'Free café');
select is((select free_plan from public.organizations where id = 'f1000000-0000-4000-8000-000000000002'),
  true, 'with the switch on Free, a new organization has Free (as before)');
select is((select free_plan from public.organizations where id = 'f1000000-0000-4000-8000-000000000001'),
  false, 'an organization keeps what it started on when the switch flips');

select throws_ok(
  $$ update public.signup_settings set new_signups = 'solo' where id $$,
  '23514', null, 'the switch is trial or free only');

-- A signed-in owner can neither read nor flip it.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select count(*) from public.signup_settings $$, '42501', null,
  'an owner cannot read the switch');
reset role;

select * from finish();
rollback;
