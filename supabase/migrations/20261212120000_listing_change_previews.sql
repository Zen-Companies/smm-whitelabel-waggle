-- Google listing edits by AI assistants (T88, 12 Dec): preview_listing_change stores exactly the
-- change the owner is shown and returns its id as a one-time confirmation; apply_listing_change
-- sends that stored change and nothing else, once, within 30 minutes, for the same login and
-- assistant (the post_previews pattern, 17 Nov).
-- Server-only: RLS on, no policies, and AI assistants' tokens refused like every RLS table.
create table public.listing_change_previews (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  created_by uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  social_account_id uuid not null references public.social_accounts (id) on delete cascade,
  -- One ListingChange (features/google-listing/edits.ts), checked again before it's sent.
  change jsonb not null check (jsonb_typeof(change) = 'object'),
  -- The plain-words lines the owner was shown.
  summary text[] not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);

create index listing_change_previews_tenant_created
  on public.listing_change_previews (tenant_id, created_at desc);

alter table public.listing_change_previews enable row level security;

create policy "no oauth clients" on public.listing_change_previews as restrictive
  for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

-- A purged brand's previews go with it (T21), like post_previews.
create function private.forget_purged_listing_previews()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.listing_change_previews where tenant_id = new.id;
  return new;
end;
$$;

create trigger tenants_forget_purged_listing_previews after update of purged_at on public.tenants
  for each row when (old.purged_at is null and new.purged_at is not null)
  execute function private.forget_purged_listing_previews();
