-- Only 3 things end onboarding (owner, 10 Dec): the ways out are stored as their own values, and
-- nothing else is accepted. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into public.tenants (id, name) values ('e1000000-0000-4000-8000-000000000001', 'Tenant E');

select lives_ok(
  $$ update public.tenants set onboarding_done_at = now(), onboarding_done_how = 'finish_later'
     where id = 'e1000000-0000-4000-8000-000000000001' $$,
  'Finish later is stored'
);
select lives_ok(
  $$ update public.tenants set onboarding_done_how = 'go_home'
     where id = 'e1000000-0000-4000-8000-000000000001' $$,
  'Go to my home is stored'
);
select lives_ok(
  $$ update public.tenants set onboarding_done_how = 'first_win'
     where id = 'e1000000-0000-4000-8000-000000000001' $$,
  'the first win is stored'
);
select lives_ok(
  $$ update public.tenants set onboarding_done_how = 'left'
     where id = 'e1000000-0000-4000-8000-000000000001' $$,
  'rows written before 10 Dec (left) stay valid'
);
select lives_ok(
  $$ update public.tenants set onboarding_done_how = 'free_month'
     where id = 'e1000000-0000-4000-8000-000000000001' $$,
  'starting the free month is stored (onboarding P6, 11 Dec)'
);
select throws_ok(
  $$ update public.tenants set onboarding_done_how = 'clicked_a_link'
     where id = 'e1000000-0000-4000-8000-000000000001' $$,
  '23514',
  null,
  'anything else is refused'
);

select * from finish();
rollback;
