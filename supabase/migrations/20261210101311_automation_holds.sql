-- Teach Waggle → Automations, part 3 (owner decisions 6b, 11, 12 and 13 of 10 Dec). Additive.
--
-- 6b: the menu can be a photo. One per brand, in the public "pictures" bucket under an
--     unguessable path (Zernio's dmMedia needs a public URL Meta can download).
-- 11: "Pause all replies" has three choices. replies_paused stays Waggle's own replies;
--     automations_paused is the brand's Zernio automations.
-- 12: an account that disconnects stops its automations; on reconnect the ones that were on go
--     back on. automations_held says whether the job step already did that for the account's
--     current status, so the webhook only stores (rule 3) and a job does the Zernio calls.
-- 13: a fact an automation sends that is removed from Business info switches it off.
--
-- automation_holds remembers which automations Waggle switched off, and why. An automation goes
-- back on only when its last hold is lifted; one the owner switched off was never held, so it
-- stays off. Members read their brand's rows (the cards say why); only the server writes.

alter table public.tenants
  add column automations_paused boolean not null default false,
  add column menu_photo_path text check (char_length(menu_photo_path) <= 300);

alter table public.social_accounts
  add column automations_held boolean not null default false;
-- Accounts already disconnected: nothing to stop now (and nothing to restore later).
update public.social_accounts set automations_held = true where status = 'disconnected';
-- The job step's work: accounts whose automations don't match their status yet.
create index social_accounts_automations_to_sync on public.social_accounts (id)
  where (status = 'disconnected') <> automations_held;

create table public.automation_holds (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  kind text not null check (kind in ('comment', 'flow', 'sequence')),
  -- Zernio's id of the automation.
  automation_id text not null check (char_length(automation_id) between 1 and 100),
  reason text not null check (reason in ('paused', 'disconnected', 'fact_removed')),
  -- disconnected: the account that went.
  social_account_id uuid references public.social_accounts (id) on delete cascade,
  -- fact_removed: which fact, and the value the automation still holds (to swap when it's back).
  fact text check (fact in ('booking', 'menu', 'website', 'shop', 'menu_photo')),
  fact_value text check (char_length(fact_value) <= 2000),
  check ((reason = 'disconnected') = (social_account_id is not null)),
  check ((reason = 'fact_removed') = (fact is not null))
);
create unique index automation_holds_one
  on public.automation_holds (tenant_id, kind, automation_id, reason, coalesce(fact, ''));
create index automation_holds_tenant_reason on public.automation_holds (tenant_id, reason);

alter table public.automation_holds enable row level security;
grant select on public.automation_holds to authenticated;
create policy "members read their tenant" on public.automation_holds
  for select to authenticated using (tenant_id in (select private.user_tenant_ids()));
create policy "no oauth clients" on public.automation_holds as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

-- A purged brand's holds and menu photo go with it (T21).
create function private.forget_purged_automation_holds()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.automation_holds where tenant_id = new.id;
  return new;
end;
$$;

create trigger tenants_forget_purged_automation_holds after update of purged_at on public.tenants
  for each row when (old.purged_at is null and new.purged_at is not null)
  execute function private.forget_purged_automation_holds();

create function private.purged_brand_drops_menu_photo()
returns trigger
language plpgsql
as $$
begin
  new.menu_photo_path := null;
  return new;
end;
$$;

create trigger tenants_purged_drop_menu_photo before update of purged_at on public.tenants
  for each row when (old.purged_at is null and new.purged_at is not null)
  execute function private.purged_brand_drops_menu_photo();
