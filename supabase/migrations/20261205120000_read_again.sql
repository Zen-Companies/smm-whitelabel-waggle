-- Onboarding fix 6 (board "Fix 6 · Read the last 30 days again", approved 4 Dec; the owner chose
-- "give users the option"): a real account is read once, but its owner may read its last 30 days
-- again, once every 30 days, and it reads again on its own when the earlier read gave up or its
-- business was deleted. Additive:
-- 1. catch_ups.reread: this read is a read again; reread_of: the read it follows.
-- 2. catch_ups.superseded_at: an earlier read of the same real account that a read again replaced.
--    It stays (history: where and when it was read, the 30-day count); only the newest read of an
--    account keeps its account_key unique, so a read again can take the key.
-- catch_ups keeps its RLS (members read their tenant); written by the app with the service role,
-- audited (catch_up_reread).

alter table public.catch_ups
  add column reread boolean not null default false,
  add column reread_of uuid references public.catch_ups (id) on delete set null,
  add column superseded_at timestamptz;

drop index public.catch_ups_account_key_idx;
create unique index catch_ups_account_key_idx on public.catch_ups (account_key)
  where account_key is not null and superseded_at is null;
