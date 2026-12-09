-- Connecting on a phone: the rescue (board RPhoneConnectRescue, approved 9 Dec). Additive.
--
-- A connect started on a phone that never finished offers "Finish on my computer": Waggle emails
-- the owner's own login address a one-time link. Opened on a computer, it works once, for 30
-- minutes, signs that login in there (a magic link verified on the server) and opens Connect for
-- that business and platform. Only the SHA-256 hash of the token is stored. Service role only:
-- RLS on, no policies for anon or authenticated (like sign_in_handoffs).

create table public.connect_finish_links (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (char_length(token_hash) = 64),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text not null check (platform in ('instagram', 'facebook', 'tiktok')),
  -- The phone's try this link rescues, when there was one (for "Finished on your computer.").
  attempt_id uuid references public.connect_attempts (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);

-- Rate limit: links made by one login in the last hour.
create index connect_finish_links_user_created on public.connect_finish_links (user_id, created_at);
-- The phone looks for a used link for its business and platform.
create index connect_finish_links_tenant_platform
  on public.connect_finish_links (tenant_id, platform, created_at desc);

alter table public.connect_finish_links enable row level security;
create policy "no oauth clients" on public.connect_finish_links as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
revoke all on public.connect_finish_links from anon, authenticated;

-- A purged brand's finish links go with it (T21), like its connect attempts.
create function private.forget_purged_connect_finish_links()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.connect_finish_links where tenant_id = new.id;
  return new;
end;
$$;

create trigger tenants_forget_purged_connect_finish_links after update of purged_at on public.tenants
  for each row when (old.purged_at is null and new.purged_at is not null)
  execute function private.forget_purged_connect_finish_links();
