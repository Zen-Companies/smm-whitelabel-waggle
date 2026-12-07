-- Combined onboarding, part 2 (approved 5 Dec, Walter's 8a "Talk to us"). Additive only.
--
-- The Business row on the plan page opens a short form: the business's name, how many locations,
-- the best way to reach them and an optional note. Each request is kept here for our team (Staff →
-- Customers reads it with the service role), audited (business_request_sent) and sent to HighLevel
-- as the full event business_request. A member inserts their own request for a business they
-- belong to (RLS); members read their own business's requests. Deleted with the business when it
-- is purged (it holds the owner's words).

create table public.business_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  organization_id uuid references public.organizations (id) on delete set null,
  user_id uuid not null references auth.users (id) on delete cascade,
  business_name text not null check (char_length(business_name) between 1 and 120),
  locations text not null check (locations in ('1', '2-5', '6-20', '20+')),
  reach_by text not null check (reach_by in ('email', 'text', 'call')),
  note text check (note is null or char_length(note) <= 1000),
  created_at timestamptz not null default now()
);

create index business_requests_created on public.business_requests (created_at desc);
create index business_requests_tenant on public.business_requests (tenant_id);

alter table public.business_requests enable row level security;
grant select, insert on public.business_requests to authenticated;
create policy "members read their tenant" on public.business_requests
  for select to authenticated using (tenant_id in (select private.user_tenant_ids()));
create policy "members insert their own" on public.business_requests
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and tenant_id in (select private.user_tenant_ids())
  );
create policy "no oauth clients" on public.business_requests as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

-- A purged brand's requests go with it (T21; they hold the owner's words).
create function private.forget_purged_business_requests()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.business_requests where tenant_id = new.id;
  return new;
end;
$$;

create trigger tenants_forget_purged_business_requests after update of purged_at on public.tenants
  for each row when (old.purged_at is null and new.purged_at is not null)
  execute function private.forget_purged_business_requests();
