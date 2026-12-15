-- Which ad brought a paying customer (14 Dec): the report follows one login from its link to a
-- connected account, a card trial and a payment, counts each person once, leaves out test brands
-- and people who only joined a team, and nobody signed in can read it. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, email)
select ('55000000-0000-4000-8000-00000000000' || n)::uuid, 'src' || n || '@test.local'
from generate_series(1, 6) n;
select public.create_personal_org(('55000000-0000-4000-8000-00000000000' || n)::uuid)
from generate_series(1, 6) n;

-- 1 paid, 2 signed up only (same campaign, another ad), 3 Google without tags, 4 nothing stored,
-- 5 holds a test brand, 6 only joined a team.
insert into public.signup_sources (user_id, utm_source, utm_campaign, utm_content, gclid) values
  ('55000000-0000-4000-8000-000000000001', 'Pgtap', 'launch', 'ad_one', null),
  ('55000000-0000-4000-8000-000000000002', 'pgtap', 'launch', 'ad_two', null),
  ('55000000-0000-4000-8000-000000000003', null, 'pgtap_g', null, 'click'),
  ('55000000-0000-4000-8000-000000000005', 'pgtap', 'launch', 'ad_one', null),
  ('55000000-0000-4000-8000-000000000006', 'pgtap', 'launch', 'ad_one', null);

create function pg_temp.org(n int) returns uuid language sql as $$
  select id from public.organizations
  where personal_of = ('55000000-0000-4000-8000-00000000000' || n)::uuid
$$;

insert into public.tenants (id, name, organization_id, is_test) values
  ('55100000-0000-4000-8000-000000000001', 'Paid', pg_temp.org(1), false),
  ('55100000-0000-4000-8000-000000000005', 'Test brand', pg_temp.org(5), true);
insert into public.social_accounts (tenant_id, zernio_account_id, platform, status) values
  ('55100000-0000-4000-8000-000000000001', 'src-acc-1', 'instagram', 'active'),
  ('55100000-0000-4000-8000-000000000001', 'src-acc-2', 'facebook', 'disconnected');
insert into public.org_billing
  (organization_id, stripe_customer_id, stripe_subscription_id, plan, status, trial_ends_at, first_paid_at)
values (pg_temp.org(1), 'cus_src_1', 'sub_src_1', 'solo', 'active', now(), now())
on conflict (organization_id) do update set
  stripe_subscription_id = excluded.stripe_subscription_id, plan = excluded.plan,
  status = excluded.status, trial_ends_at = excluded.trial_ends_at,
  first_paid_at = excluded.first_paid_at;
insert into public.organization_invites
  (organization_id, email, role, token_hash, invited_by, accepted_at, accepted_by)
values (pg_temp.org(1), 'src6@test.local', 'member', 'src-hash', '55000000-0000-4000-8000-000000000001',
  now(), '55000000-0000-4000-8000-000000000006');

select results_eq(
  $$ select signups, connected_social, card_trials, paid from public.signup_source_report
     where level = 'campaign' and source = 'pgtap' and campaign = 'launch' $$,
  $$ values (2::bigint, 1::bigint, 1::bigint, 1::bigint) $$,
  'per campaign: each person once, test brands and team joiners left out'
);
select results_eq(
  $$ select ad, signups, paid from public.signup_source_report
     where level = 'ad' and source = 'pgtap' order by ad $$,
  $$ values ('ad_one', 1::bigint, 1::bigint), ('ad_two', 1::bigint, 0::bigint) $$,
  'per ad: the payment sits on the ad that brought it'
);
select is(
  (select source from public.signup_source_report where level = 'ad' and campaign = 'pgtap_g'),
  'google (click id only)',
  'a Google click without tags is still Google'
);
select ok(
  (select signups from public.signup_source_report
   where level = 'campaign' and source = '(not recorded)') >= 1,
  'a sign-up with nothing stored is counted as not recorded'
);
select throws_ok(
  $$ insert into public.signup_sources (user_id) values ('55000000-0000-4000-8000-000000000001') $$,
  '23505', null, 'one row per login'
);

delete from auth.users where id = '55000000-0000-4000-8000-000000000003';
select is_empty(
  $$ select 1 from public.signup_sources where user_id = '55000000-0000-4000-8000-000000000003' $$,
  'the row goes with the login'
);

delete from auth.users where id = '55000000-0000-4000-8000-000000000001';
select ok(
  (select paid from public.signup_source_report
   where level = 'campaign' and source = '(login deleted)') >= 1,
  'a paying customer whose login was deleted stays in the totals'
);

set local role authenticated;
select throws_ok($$ select * from public.signup_sources $$, '42501', null, 'nobody signed in reads the sources');
select throws_ok($$ select * from public.signup_source_report $$, '42501', null, 'nor the report');
reset role;
set local role service_role;
select lives_ok($$ select * from public.signup_source_report $$, 'the server reads the report');

select * from finish();
rollback;
