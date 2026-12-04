-- Onboarding fix 4 (board "Fix 4 · We couldn't read your messages", approved 4 Dec): when a read
-- had Instagram's message access off (catch_ups.dm_access_missing), setup no longer calls the page
-- quiet on comments alone. The owner turns access on and taps Check again (the same read carries
-- on with the last 30 days of messages), or taps Carry on with comments only. Additive:
-- 1. catch_ups.comments_only_at: the owner chose to carry on with comments only (the sort goes on).
-- 2. catch_ups.dms_reread_at: message access came on after the read; the same read is reading the
--    30 days of messages before this time (the one-read rule: a read continuing, not a new one).
-- catch_ups keeps its RLS (members read their tenant); written by the app with the service role,
-- audited (catch_up_comments_only, catch_up_messages_checked, catch_up_messages_reread).

alter table public.catch_ups
  add column comments_only_at timestamptz,
  add column dms_reread_at timestamptz;
