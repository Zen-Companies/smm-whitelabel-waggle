-- Onboarding fix 1 (4 Dec, owner decided "the email confirms itself"). Additive.
--
-- 23 of 26 email sign-ups never opened Waggle's own confirm link, so they got no results email and
-- no message alerts. Now the results email and the first "a message needs you" alert go to them
-- anyway, and their button is a confirm-and-open link: one tap confirms the address and opens the
-- page. Each such link is its own row here, so a later email never breaks an earlier one (the
-- sign-up link in email_confirmations is still replaced when a new confirm email goes out).
-- Only the hash of the token is stored; links expire. Service role only (RLS on, no policies).

create table public.email_confirm_links (
  token_hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The address the link went to: a link for an old address never confirms a changed one.
  email text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index email_confirm_links_user on public.email_confirm_links (user_id);

alter table public.email_confirm_links enable row level security;
create policy "no oauth clients" on public.email_confirm_links as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
revoke all on public.email_confirm_links from anon, authenticated;

-- The first alert to someone who hasn't confirmed goes out once (claimed here); later alerts wait
-- for the confirm, as before.
alter table public.email_confirmations add column first_alert_sent_at timestamptz;
