-- T21 offboarding: owners lose an offboarded brand through RLS, can't offboard or restore one
-- themselves, and every table holding a brand's rows is either deleted by purge_tenant or kept on
-- purpose. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into auth.users (id, email) values ('f0000000-0000-4000-8000-000000000001', 'owner-f@test.local');
insert into public.tenants (id, name) values
  ('f1000000-0000-4000-8000-000000000001', 'Leaving F'),
  ('f1000000-0000-4000-8000-000000000002', 'Staying F');
insert into public.tenant_members (tenant_id, user_id) values
  ('f1000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001'),
  ('f1000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000001');

-- Every foreign key to tenants, minus the tables purge_tenant deletes and the ones it keeps.
-- A new tenant table fails this until it is added to purge_tenant (or kept here on purpose).
select is(
  (select array_agg(c.conrelid::regclass::text order by 1)
   from pg_constraint c
   where c.contype = 'f' and c.confrelid = 'public.tenants'::regclass
     and c.conrelid::regclass::text not in (
       'drafts', 'alerts', 'notifications', 'leads', 'inbound_items', 'conversations',
       'post_metrics', 'posts', 'analytics_snapshots', 'kb_suggestions', 'kb_entries',
       'lab_runs', 'lab_cases', 'autonomy_settings', 'feature_flags', 'mcp_calls',
       'social_accounts', 'tenant_members',
       -- deleted by the tenants_forget_purged(_previews) triggers when purge_tenant sets purged_at
       'organization_member_brands', 'post_previews', 'media_uploads', 'followup_settings',
       -- deleted with its alert (alert_id on delete cascade) when purge_tenant deletes alerts
       'alert_digest_entries',
       -- deleted with their account (social_account_id on delete cascade)
       'missed_messages',
       -- deleted by the tenants_forget_purged_catch_ups trigger (20 Nov: a catch-up outlives
       -- its account row, keyed on the real account, until the brand is purged)
       'catch_ups',
       -- deleted by the tenants_forget_purged_connect_attempts trigger (Fix 1, 24 Nov)
       'connect_attempts',
       -- deleted by the tenants_forget_purged_connect_finish_links trigger (phone rescue, 9 Dec)
       'connect_finish_links',
       -- deleted by the tenants_forget_purged_inbox_rows trigger (Inbox by sender, 26 Nov)
       'inbox_reads',
       -- deleted by the tenants_forget_purged_weekly_checks trigger (weekly check-up, 26 Nov)
       'weekly_checks',
       -- deleted by the tenants_forget_purged_post_repeats trigger (Posts Round 5, 27 Nov)
       'post_repeats',
       -- deleted by the tenants_forget_purged_setup_post_ideas trigger (quiet accounts, 4 Dec)
       'setup_post_ideas',
       -- deleted by the tenants_forget_purged_business_requests trigger (Talk to us, 5 Dec)
       'business_requests',
       -- deleted by the tenants_forget_purged_ai_setup trigger (Set up with your AI, 30 Nov)
       'setup_items', 'voice_profiles',
       -- deleted by the tenants_forget_purged_automation_holds trigger (Teach redesign, 10 Dec)
       'automation_holds',
       -- deleted by the tenants_forget_purged_business_listings trigger (Know faster, 10 Dec)
       'business_listings',
       -- deleted by the tenants_forget_purged_listing_previews trigger (Google listing edits, 12 Dec)
       'listing_change_previews',
       -- deleted by the tenants_forget_purged_day trigger (Your day with Waggle, 17 Dec)
       'day_things', 'day_previews', 'day_lines',
       -- kept: costs and the audit trail
       'ai_usage', 'audit_log',
       -- kept: the last day usage at cost was charged for (billing, no customer data; 14 Dec), so
       -- days already charged are never charged again
       'usage_charged_through',
       -- kept: feedback stays with the person (its tenant_id is set null if the brand row goes)
       'feedback',
       -- kept: a person's steps from sign-up to card (1 Dec; tenant_id set null if the brand goes)
       'journey_steps')),
  null,
  'every tenant table is deleted by purge_tenant or kept on purpose'
);

select isnt(
  public.offboard_tenant('f1000000-0000-4000-8000-000000000001', null),
  null,
  'offboard_tenant marks the brand'
);
select is(
  public.purge_tenant('f1000000-0000-4000-8000-000000000001'),
  false,
  'purge_tenant does nothing before the 3 months are over'
);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"f0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

select results_eq(
  $$ select id from public.tenants $$,
  $$ values ('f1000000-0000-4000-8000-000000000002'::uuid) $$,
  'the owner no longer sees the offboarded brand'
);
select throws_ok(
  $$ select public.restore_tenant('f1000000-0000-4000-8000-000000000001', null) $$,
  '42501', null, 'restore_tenant: server only'
);
select throws_ok(
  $$ select public.offboard_tenant('f1000000-0000-4000-8000-000000000002', null) $$,
  '42501', null, 'offboard_tenant: server only'
);
select throws_ok(
  $$ update public.tenants set offboarded_at = null where id = 'f1000000-0000-4000-8000-000000000002' $$,
  '42501', null, 'an owner cannot change offboarding columns'
);

select * from finish();
rollback;
