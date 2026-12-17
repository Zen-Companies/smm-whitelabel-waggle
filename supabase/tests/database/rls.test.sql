-- RLS: a member of tenant A can't read or write tenant B's rows (docs/tasks.md T1).
-- Run with `supabase test db` (pnpm test:db). Everything rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(101);

-- Fixtures, as postgres (bypasses RLS) ---------------------------------------------------------

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'owner-a@test.local'),
  ('b0000000-0000-4000-8000-000000000001', 'owner-b@test.local');

insert into public.tenants (id, name) values
  ('a1000000-0000-4000-8000-000000000001', 'Tenant A'),
  ('b1000000-0000-4000-8000-000000000001', 'Tenant B');

insert into public.tenant_members (tenant_id, user_id) values
  ('a1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001');

insert into public.social_accounts (id, tenant_id, zernio_account_id, platform) values
  ('a2000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'acc_a', 'instagram'),
  ('b2000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'acc_b', 'instagram');

insert into public.conversations (id, tenant_id, social_account_id, zernio_conversation_id, platform) values
  ('a3000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000001', 'conv_a', 'instagram'),
  ('b3000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000001', 'conv_b', 'instagram');

insert into public.inbound_items (id, tenant_id, social_account_id, kind, zernio_message_id, conversation_id, text, received_at) values
  ('a4000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000001', 'dm', 'msg_a', 'a3000000-0000-4000-8000-000000000001', 'hi from A', now()),
  ('b4000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000001', 'dm', 'msg_b', 'b3000000-0000-4000-8000-000000000001', 'hi from B', now());

insert into public.drafts (tenant_id, item_id, body) values
  ('a1000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001', 'reply A'),
  ('b1000000-0000-4000-8000-000000000001', 'b4000000-0000-4000-8000-000000000001', 'reply B');

insert into public.posts (tenant_id, content, target_account_ids) values
  ('a1000000-0000-4000-8000-000000000001', 'post A', '{a2000000-0000-4000-8000-000000000001}'),
  ('b1000000-0000-4000-8000-000000000001', 'post B', '{b2000000-0000-4000-8000-000000000001}');

insert into public.kb_entries (id, tenant_id, title, content) values
  ('a5000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'Hours A', '9-5'),
  ('b5000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'Hours B', '9-5');

insert into public.leads (tenant_id, item_id, name) values
  ('a1000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001', 'Lead A'),
  ('b1000000-0000-4000-8000-000000000001', 'b4000000-0000-4000-8000-000000000001', 'Lead B');

insert into public.audit_log (tenant_id, item_id, action, actor) values
  ('a1000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001', 'classified', 'system'),
  ('b1000000-0000-4000-8000-000000000001', 'b4000000-0000-4000-8000-000000000001', 'classified', 'system');

insert into public.ai_usage (tenant_id, item_id, purpose, provider, model) values
  ('a1000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001', 'classify', 'jev', 'jev-test'),
  ('b1000000-0000-4000-8000-000000000001', 'b4000000-0000-4000-8000-000000000001', 'classify', 'jev', 'jev-test');

insert into public.kb_suggestions (tenant_id, title) values
  ('a1000000-0000-4000-8000-000000000001', 'Parking A'),
  ('b1000000-0000-4000-8000-000000000001', 'Parking B');

insert into public.analytics_snapshots (tenant_id, key, data) values
  ('a1000000-0000-4000-8000-000000000001', 'dashboard:30:all', '{"who": "A"}'),
  ('b1000000-0000-4000-8000-000000000001', 'dashboard:30:all', '{"who": "B"}');
insert into public.post_metrics (tenant_id, provider_post_id, platform, caption) values
  ('a1000000-0000-4000-8000-000000000001', 'pa', 'instagram', 'Post A'),
  ('b1000000-0000-4000-8000-000000000001', 'pb', 'instagram', 'Post B');

insert into public.webhook_events (id, source, event_type, payload)
values ('evt_1', 'zernio', 'message.received', '{}');

insert into public.connect_attempts (tenant_id, user_id, platform, outcome, error) values
  ('a1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'instagram', 'failed', 'error_a'),
  ('b1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'facebook', 'failed', 'error_b');

-- Inbox by sender (26 Nov): who last opened a row, and automated senders.
insert into public.inbox_senders (tenant_id, social_account_id, sender_key, automated) values
  ('a1000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000001', 'sender_a', true),
  ('b1000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000001', 'sender_b', true);
insert into public.inbox_reads (tenant_id, user_id, group_key) values
  ('a1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'g_a'),
  ('b1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'g_b');

-- Weekly check-up (26 Nov): each business's runs and numbers.
insert into public.weekly_checks (tenant_id, trigger, window_start, window_end, summary) values
  ('a1000000-0000-4000-8000-000000000001', 'check_now', now() - interval '7 days', now(), '{"who": "A"}'),
  ('b1000000-0000-4000-8000-000000000001', 'check_now', now() - interval '7 days', now(), '{"who": "B"}');

-- Repeat posts (Posts Round 5): each business's repeat rules and the post text they copy.
insert into public.post_repeats (tenant_id, every, weekday, at_time, time_zone, content, target_account_ids, last_slot) values
  ('a1000000-0000-4000-8000-000000000001', 'week', 5, '09:00', 'UTC', 'repeat A', '{a2000000-0000-4000-8000-000000000001}', now()),
  ('b1000000-0000-4000-8000-000000000001', 'week', 5, '09:00', 'UTC', 'repeat B', '{b2000000-0000-4000-8000-000000000001}', now());

-- Saved posts from setup (quiet accounts, part 3): each business's 3 posts Worker Bee wrote.
insert into public.setup_post_ideas (tenant_id, position, title, content, plan_day, plan_time, time_zone, planned_for) values
  ('a1000000-0000-4000-8000-000000000001', 1, 'idea A', 'post A', '2026-12-08', '07:30', 'UTC', '2026-12-08 07:30+00'),
  ('b1000000-0000-4000-8000-000000000001', 1, 'idea B', 'post B', '2026-12-08', '07:30', 'UTC', '2026-12-08 07:30+00');

-- The sender key rules the backfill and the insert trigger share.
select is(private.email_address_in('Carla Mendoza <Carla@Example.com>'), 'carla@example.com',
  'sender key: the address out of a display name, lower-case');
select is(private.fallback_sender_key('comment', null, ' @Jess.Bakes '), 'name:jess.bakes',
  'sender key: a comment by its handle');
select is(private.fallback_sender_key('review', null, 'Ben'), null, 'sender key: none for a review');

-- Schema rules (CLAUDE.md rule 9) -------------------------------------------------------------

select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity $$,
  'every public table has RLS enabled'
);

select is_empty(
  $$ select t.table_name from information_schema.tables t
     where t.table_schema = 'public' and t.table_type = 'BASE TABLE'
       -- mcp_grants belongs to a login and lists several brands (tenant_ids); staff tables belong to
       -- Zen Companies people, not a brand. Both are server-only (oauth_block.test.sql, staff.test.sql).
       -- organization tables sit above brands (organizations.test.sql covers their RLS).
       and t.table_name not in ('tenants', 'webhook_events', 'platform_state', 'mcp_grants',
                                'staff_members', 'staff_role_permissions', 'organizations',
                                'organization_members', 'organization_invites', 'organization_audit',
                                'beta_codes', 'beta_access', 'beta_attempts',
                                'feedback_nudges',
                                -- billing belongs to the organization (T86), server-only.
                                'plan_settings', 'org_billing', 'reply_top_ups', 'plan_settings_changes',
                                'platform_settings', 'platform_settings_changes', 'usage_charges',
                                -- Waggle emails (18 Nov): a person's own choice, and the site default.
                                'notification_prefs', 'email_settings', 'email_settings_changes',
                                -- CRM sync (18 Nov): per owner / per login, server-only.
                                'crm_events', 'user_activity',
                                -- Free plan idle disconnect (20 Nov): per organization, server-only.
                                'org_idle', 'first_morning_emails', 'email_opt_outs',
                                -- Confirm later (hotfix 21 Nov): per login, server-written.
                                -- Its confirm-and-open links (fix 1, 4 Dec): per login, server-only.
                                'email_confirmations', 'email_confirm_links',
                                -- Leaving an in-app browser (Fix 8, 4 Dec): a login's one-time hand-off.
                                'sign_in_handoffs',
                                -- Give a month, get a month (23 Nov): per organization, server-only.
                                'referral_codes', 'referrals',
                                -- Staff → Promotions (24 Nov): global, server-only.
                                'promotions', 'promotion_changes',
                                -- Reminder before the first charge (24 Nov): per organization, server-only.
                                'trial_reminders',
                                -- No Free plan for new sign-ups (30 Nov): the global switch, server-only.
                                'signup_settings', 'signup_settings_changes',
                                -- Mobile number at sign-up (2 Dec): per login, server-written.
                                'user_contact', 'user_contact_changes',
                                -- Which ad brought them (14 Dec): per login, server-only.
                                'signup_sources')
       and not exists (select 1 from information_schema.columns c
                       where c.table_schema = 'public' and c.table_name = t.table_name
                         and c.column_name = 'tenant_id') $$,
  'every tenant table has tenant_id'
);

-- Default autonomy settings (PRD F9) ----------------------------------------------------------

select results_eq(
  $$ select category, mode from public.autonomy_settings
     where tenant_id = 'a1000000-0000-4000-8000-000000000001' order by category $$,
  $$ values ('complaint', 'approve'), ('faq', 'approve'), ('lead', 'approve'), ('spam', 'off'), ('unclear', 'approve') $$,
  'a new tenant gets the default autonomy settings (complaint and unclear drafted, 2 Dec)'
);

-- Cross-tenant references are impossible even for the service role -----------------------------

select throws_ok(
  $$ insert into public.drafts (tenant_id, item_id, body)
     values ('a1000000-0000-4000-8000-000000000001', 'b4000000-0000-4000-8000-000000000001', 'x') $$,
  '23503', null, 'a draft cannot point at another tenant''s item'
);

-- Act as the owner of tenant A ------------------------------------------------------------------

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

-- Reads: A sees its own rows and none of B's, on every tenant table.

select results_eq($$ select name from public.tenants $$, $$ values ('Tenant A') $$, 'tenants: only A');
select results_eq($$ select count(*)::int from public.tenant_members $$, array[1], 'tenant_members: only A');
select results_eq($$ select zernio_account_id from public.social_accounts $$, $$ values ('acc_a') $$, 'social_accounts: only A');
select results_eq($$ select zernio_conversation_id from public.conversations $$, $$ values ('conv_a') $$, 'conversations: only A');
select results_eq($$ select text from public.inbound_items $$, $$ values ('hi from A') $$, 'inbound_items: only A');
select results_eq($$ select body from public.drafts $$, $$ values ('reply A') $$, 'drafts: only A');
select results_eq($$ select content from public.posts $$, $$ values ('post A') $$, 'posts: only A');
select results_eq($$ select title from public.kb_entries $$, $$ values ('Hours A') $$, 'kb_entries: only A');
select results_eq($$ select count(*)::int from public.autonomy_settings $$, array[5], 'autonomy_settings: only A');
select results_eq($$ select name from public.leads $$, $$ values ('Lead A') $$, 'leads: only A');
select results_eq($$ select count(*)::int from public.audit_log $$, array[1], 'audit_log: only A');
select results_eq($$ select count(*)::int from public.ai_usage $$, array[1], 'ai_usage: only A');
select throws_ok($$ select * from public.webhook_events $$, '42501', null, 'webhook_events: no client access');
select throws_ok($$ select * from public.lab_cases $$, '42501', null, 'lab_cases: no client access');
select throws_ok($$ select * from public.lab_runs $$, '42501', null, 'lab_runs: no client access');
-- Your day with Waggle (17 Dec): server only; your_day.test.sql has the rest.
select throws_ok($$ select * from public.day_things $$, '42501', null, 'day_things: no client access');
select throws_ok($$ select * from public.day_previews $$, '42501', null, 'day_previews: no client access');
select throws_ok($$ select * from public.day_lines $$, '42501', null, 'day_lines: no client access');
select results_eq($$ select title from public.kb_suggestions $$, $$ values ('Parking A') $$, 'kb_suggestions: only A');
select results_eq($$ select data->>'who' from public.analytics_snapshots $$, $$ values ('A') $$, 'analytics_snapshots: only A');
select results_eq($$ select caption from public.post_metrics $$, $$ values ('Post A') $$, 'post_metrics: only A');
select results_eq($$ select error from public.connect_attempts $$, $$ values ('error_a') $$, 'connect_attempts: only A');
select results_eq($$ select sender_key from public.inbox_senders $$, $$ values ('sender_a') $$, 'inbox_senders: only A');
select results_eq($$ select group_key from public.inbox_reads $$, $$ values ('g_a') $$, 'inbox_reads: only own');
select results_eq($$ select summary->>'who' from public.weekly_checks $$, $$ values ('A') $$, 'weekly_checks: only A');
select results_eq($$ select content from public.post_repeats $$, $$ values ('repeat A') $$, 'post_repeats: only A');
select results_eq($$ select title from public.setup_post_ideas $$, $$ values ('idea A') $$, 'setup_post_ideas: only A');
select results_eq($$ select public.inbox_conversation_count('b1000000-0000-4000-8000-000000000001', array['new']) $$,
  array[0], 'inbox_conversation_count: nothing of B');
select is_empty($$ select * from public.inbox_conversations('b1000000-0000-4000-8000-000000000001', array['new']) $$,
  'inbox_conversations: nothing of B');

-- Writes on B's rows: updates and deletes match nothing, inserts are refused.

select is_empty($$ update public.tenants set name = 'pwned' where id = 'b1000000-0000-4000-8000-000000000001' returning id $$,
  'cannot update B''s tenant');
select is_empty($$ update public.kb_entries set title = 'pwned' where tenant_id = 'b1000000-0000-4000-8000-000000000001' returning id $$,
  'cannot update B''s kb entries');
select is_empty($$ delete from public.kb_entries where tenant_id = 'b1000000-0000-4000-8000-000000000001' returning id $$,
  'cannot delete B''s kb entries');
select is_empty($$ update public.posts set content = 'pwned' where tenant_id = 'b1000000-0000-4000-8000-000000000001' returning id $$,
  'cannot update B''s posts');
select is_empty($$ update public.autonomy_settings set mode = 'auto' where tenant_id = 'b1000000-0000-4000-8000-000000000001' returning category $$,
  'cannot update B''s autonomy settings');

select throws_ok(
  $$ insert into public.kb_entries (tenant_id, title, content) values ('b1000000-0000-4000-8000-000000000001', 'x', 'y') $$,
  '42501', null, 'cannot insert kb entries into B');
select throws_ok(
  $$ insert into public.posts (tenant_id, content) values ('b1000000-0000-4000-8000-000000000001', 'x') $$,
  '42501', null, 'cannot insert posts into B');
select throws_ok(
  $$ update public.kb_entries set tenant_id = 'b1000000-0000-4000-8000-000000000001' where id = 'a5000000-0000-4000-8000-000000000001' $$,
  '42501', null, 'cannot move own kb entry to B');
select throws_ok(
  $$ insert into public.posts (tenant_id, content, target_account_ids)
     values ('a1000000-0000-4000-8000-000000000001', 'x', '{b2000000-0000-4000-8000-000000000001}') $$,
  '23503', null, 'cannot target B''s social account from A''s post');

-- Pipeline tables are read-only for members, even in their own tenant.

select throws_ok($$ insert into public.inbound_items (tenant_id, social_account_id, kind, zernio_comment_id, text, received_at)
  values ('a1000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000001', 'comment', 'c1', 'x', now()) $$,
  '42501', null, 'cannot insert inbound items');
select throws_ok($$ update public.inbound_items set status = 'sent' $$, '42501', null, 'cannot change item status');
select throws_ok($$ update public.drafts set status = 'approved' $$, '42501', null, 'cannot update drafts directly');
select throws_ok($$ insert into public.drafts (tenant_id, item_id, body)
  values ('a1000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001', 'x') $$,
  '42501', null, 'cannot insert drafts');
select throws_ok($$ insert into public.leads (tenant_id, item_id) values ('a1000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001') $$,
  '42501', null, 'cannot insert leads');
select throws_ok($$ insert into public.audit_log (tenant_id, action, actor) values ('a1000000-0000-4000-8000-000000000001', 'x', 'system') $$,
  '42501', null, 'cannot write audit_log');
select throws_ok($$ delete from public.audit_log $$, '42501', null, 'cannot delete audit_log');
select throws_ok($$ insert into public.ai_usage (tenant_id, purpose, provider, model) values ('a1000000-0000-4000-8000-000000000001', 'draft', 'x', 'y') $$,
  '42501', null, 'cannot write ai_usage');
select throws_ok($$ update public.social_accounts set status = 'active' $$, '42501', null, 'cannot update social accounts');
select throws_ok($$ update public.conversations set participant_name = 'x' $$, '42501', null, 'cannot update conversations');
select throws_ok($$ insert into public.tenant_members (tenant_id, user_id) values ('b1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001') $$,
  '42501', null, 'cannot join B by inserting a membership');
select throws_ok($$ insert into public.tenants (name) values ('new') $$, '42501', null, 'cannot create tenants');
select throws_ok($$ update public.tenants set subscription_status = 'active' $$, '42501', null, 'cannot change own billing status');
select throws_ok($$ update public.kb_entries set embedding = null $$, '42501', null, 'cannot write embeddings');
select throws_ok($$ update public.tenants set ai_monthly_cap_usd = 1000 $$, '42501', null, 'cannot raise own AI cap');
select throws_ok($$ insert into public.kb_suggestions (tenant_id, title) values ('a1000000-0000-4000-8000-000000000001', 'x') $$,
  '42501', null, 'cannot insert kb_suggestions');
select throws_ok($$ update public.kb_suggestions set status = 'accepted' $$, '42501', null, 'cannot update kb_suggestions');
select throws_ok($$ update public.posts set status = 'published' $$, '42501', null, 'cannot change post status');
select throws_ok($$ insert into public.post_metrics (tenant_id, provider_post_id, platform) values ('a1000000-0000-4000-8000-000000000001', 'x', 'instagram') $$,
  '42501', null, 'cannot insert post_metrics');
select throws_ok($$ update public.analytics_snapshots set data = '{}' $$, '42501', null, 'cannot update analytics_snapshots');
select throws_ok($$ insert into public.connect_attempts (tenant_id, platform) values ('a1000000-0000-4000-8000-000000000001', 'instagram') $$,
  '42501', null, 'cannot insert connect_attempts');
select throws_ok($$ update public.connect_attempts set outcome = 'connected' $$, '42501', null, 'cannot update connect_attempts');
select throws_ok($$ delete from public.connect_attempts $$, '42501', null, 'cannot delete connect_attempts');
select throws_ok($$ insert into public.inbox_senders (tenant_id, social_account_id, sender_key)
  values ('a1000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000001', 'x') $$,
  '42501', null, 'cannot insert inbox_senders (server only)');
select throws_ok($$ update public.inbox_senders set moved_to_for_you_at = now() $$, '42501', null,
  'cannot update inbox_senders (server only)');
select throws_ok($$ insert into public.inbox_reads (tenant_id, user_id, group_key)
  values ('b1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'g') $$,
  '42501', null, 'cannot mark a row seen in B');
select throws_ok($$ insert into public.inbox_reads (tenant_id, user_id, group_key)
  values ('a1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'g') $$,
  '42501', null, 'cannot mark a row seen for someone else');
select is_empty($$ update public.inbox_reads set seen_at = now() where tenant_id = 'b1000000-0000-4000-8000-000000000001' returning group_key $$,
  'cannot update B''s reads');
select throws_ok($$ insert into public.weekly_checks (tenant_id, trigger, window_start, window_end)
  values ('a1000000-0000-4000-8000-000000000001', 'check_now', now(), now()) $$,
  '42501', null, 'cannot start a weekly check-up directly (server only)');
select throws_ok($$ update public.weekly_checks set status = 'done' $$, '42501', null,
  'cannot change weekly check-ups');
select throws_ok($$ delete from public.weekly_checks $$, '42501', null, 'cannot delete weekly check-ups');
select throws_ok($$ insert into public.post_repeats (tenant_id, every, at_time, time_zone, content, target_account_ids, last_slot)
  values ('a1000000-0000-4000-8000-000000000001', 'day', '09:00', 'UTC', 'x', '{}', now()) $$,
  '42501', null, 'cannot start a repeat directly (server only)');
select throws_ok($$ update public.post_repeats set stopped_at = now() $$, '42501', null,
  'cannot change repeats directly');
select throws_ok($$ delete from public.post_repeats $$, '42501', null, 'cannot delete repeats directly');
select throws_ok($$ update public.setup_post_ideas set claimed_at = now(), claim = 'post_now' $$, '42501', null,
  'cannot claim a saved post directly (server only)');

-- Allowed writes in A's own tenant.

select results_eq($$ update public.tenants set confidence_threshold = 0.9 returning name $$, $$ values ('Tenant A') $$,
  'can update own tenant settings');
select lives_ok($$ insert into public.kb_entries (tenant_id, title, content) values ('a1000000-0000-4000-8000-000000000001', 'New', 'z') $$,
  'can add own kb entry');
select results_eq($$ update public.kb_entries set content = '8-4' where id = 'a5000000-0000-4000-8000-000000000001' returning title $$,
  $$ values ('Hours A') $$, 'can edit own kb entry');
select lives_ok($$ insert into public.posts (tenant_id, content, target_account_ids)
  values ('a1000000-0000-4000-8000-000000000001', 'new post', '{a2000000-0000-4000-8000-000000000001}') $$,
  'can draft own post targeting own account');
select results_eq($$ update public.autonomy_settings set mode = 'auto' where category = 'faq' returning mode $$,
  $$ values ('auto') $$, 'can change own autonomy mode');
select results_eq($$ delete from public.kb_entries where title = 'New' returning title $$, $$ values ('New') $$,
  'can delete own kb entry');
select lives_ok($$ insert into public.inbox_reads (tenant_id, user_id, group_key)
  values ('a1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'g_new') $$,
  'can mark own row seen');

-- Back to postgres: B's rows are untouched -------------------------------------------------------

reset role;

select results_eq($$ select name from public.tenants where id = 'b1000000-0000-4000-8000-000000000001' $$,
  $$ values ('Tenant B') $$, 'B''s tenant unchanged');
select results_eq($$ select title from public.kb_entries where tenant_id = 'b1000000-0000-4000-8000-000000000001' $$,
  $$ values ('Hours B') $$, 'B''s kb entry unchanged');
select results_eq($$ select content from public.posts where tenant_id = 'b1000000-0000-4000-8000-000000000001' $$,
  $$ values ('post B') $$, 'B''s post unchanged');
select results_eq($$ select mode from public.autonomy_settings where tenant_id = 'b1000000-0000-4000-8000-000000000001' and category = 'faq' $$,
  $$ values ('approve') $$, 'B''s autonomy unchanged');
select results_eq($$ select count(*)::int from public.tenant_members where user_id = 'a0000000-0000-4000-8000-000000000001' $$,
  array[1], 'A did not join B');

-- Anonymous visitors see nothing ----------------------------------------------------------------

set local role anon;
select throws_ok($$ select * from public.tenants $$, '42501', null, 'anon cannot read tenants');
select throws_ok($$ select * from public.inbound_items $$, '42501', null, 'anon cannot read inbound items');
select throws_ok($$ select * from public.kb_entries $$, '42501', null, 'anon cannot read kb entries');
select throws_ok($$ select * from public.connect_attempts $$, '42501', null, 'anon cannot read connect_attempts');
select throws_ok($$ select * from public.inbox_reads $$, '42501', null, 'anon cannot read inbox_reads');
select throws_ok($$ select * from public.inbox_senders $$, '42501', null, 'anon cannot read inbox_senders');
select throws_ok($$ select * from public.weekly_checks $$, '42501', null, 'anon cannot read weekly_checks');
select throws_ok($$ select * from public.post_repeats $$, '42501', null, 'anon cannot read post_repeats');
select throws_ok($$ select * from public.setup_post_ideas $$, '42501', null, 'anon cannot read setup_post_ideas');
reset role;

select * from finish();
rollback;
