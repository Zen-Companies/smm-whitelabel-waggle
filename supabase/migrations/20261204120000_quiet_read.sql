-- Quiet accounts, part 1 (board "Quiet accounts: the whole flow", approved 4 Dec). Additive only.
--
-- 1. The 30-day read also lists the page's own posts (Zernio GET /v1/accounts/{accountId}/posts,
--    docs.zernio.com/accounts/get-account-posts): how many in the last 30 days, the time of each
--    (the 30-day strip) and their likes and comments. Null until listed, and stays null when the
--    listing failed (unknown, never a failed read). catch_ups keeps its RLS (members read).
-- 2. Worker Bee's 3 questions while Waggle reads, saved per business as tapped:
--    { want | often | reach: { value, state: answered | skipped | guessed, at } }.
-- 3. The path picked after the read (busy, quiet or new), saved once so a reload lands on the
--    same screen. Both on tenants (RLS as before); written by the app with the service role
--    (no new grant to owners), audited (read_answer_saved, read_path_chosen).

alter table public.catch_ups
  add column own_posts_checked_at timestamptz,
  add column own_posts_count integer check (own_posts_count >= 0),
  add column own_post_times timestamptz[],
  add column own_post_likes integer check (own_post_likes >= 0),
  add column own_post_comments integer check (own_post_comments >= 0);

alter table public.tenants
  add column read_answers jsonb not null default '{}'::jsonb
    check (jsonb_typeof(read_answers) = 'object'),
  add column read_path text check (read_path in ('busy', 'quiet', 'new')),
  add column read_path_at timestamptz;
