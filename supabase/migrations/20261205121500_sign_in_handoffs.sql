-- Onboarding Fix 8 (approved 4 Dec). Additive.
--
-- Inside Instagram's or Facebook's own browser, Connect can't sign in to Meta, so the in-app card
-- copies a link to open in Safari or Chrome. There the owner isn't signed in. The card now copies a
-- one-time sign-in link instead: made on tap, it works once, for 10 minutes, for the login that
-- made it, and lands on /connect. Only the hash of the token is stored. Service role only (RLS on,
-- no policies), like email_confirm_links.

create table public.sign_in_handoffs (
  token_hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The organization open when it was made (for its audit rows); null if none.
  organization_id uuid references public.organizations (id) on delete set null,
  -- The platform to connect once signed in (the tile the card stood in for).
  platform text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);

-- Rate limit: links made by one login in the last hour.
create index sign_in_handoffs_user_created on public.sign_in_handoffs (user_id, created_at);

alter table public.sign_in_handoffs enable row level security;
create policy "no oauth clients" on public.sign_in_handoffs as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
revoke all on public.sign_in_handoffs from anon, authenticated;
