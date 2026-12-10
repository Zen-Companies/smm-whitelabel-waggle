-- Staging QA, 10 Dec (Teach redesign part 3, decision 12): the job step that stops a
-- disconnected account's automations (and brings them back) retried an account Zernio kept
-- refusing every minute, forever. When it fails, the time is kept here and the account waits
-- 15 minutes before the next try. Additive; server-only like automations_held.
alter table public.social_accounts
  add column automations_sync_failed_at timestamptz;
