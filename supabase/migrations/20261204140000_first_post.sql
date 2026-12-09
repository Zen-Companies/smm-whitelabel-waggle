-- Quiet accounts, part 2 (board "Quiet accounts: the whole flow", approved 4 Dec). Additive only.
--
-- One free post without a card: an owner on the no-card start may publish exactly one post, to
-- the platform they connected, through the normal posting path. The app claims it on the
-- business before sending (first_free_post_at, set only while empty, or again when that post
-- failed) and keeps which post it was (first_post_id) so step 4 and What's waiting can show it.
-- Written by the app with the service role (no new grant to owners); tenants keeps its RLS.
-- Audited (first_post_published, first_post_refused).

alter table public.tenants
  add column first_free_post_at timestamptz,
  add column first_post_id uuid references public.posts (id) on delete set null;
