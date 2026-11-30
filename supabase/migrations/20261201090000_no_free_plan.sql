-- No Free plan for new sign-ups (board "No Free plan", Option A, approved 30 Nov by Febron, from
-- Walter). Every new organization starts on Solo (or Team) with the free month and a card; the
-- organizations that exist when this runs keep Free exactly as it is. A switch on Staff → Switches
-- brings Free back for new sign-ups without a deploy. Additive only.

-- 1. Which organizations have the Free plan. True: the organization falls back to Free (1 account,
-- 100 replies) whenever it has no live paid plan, as before. False: no Free plan; without a free
-- month or a paid plan the app shows the locked screen. Every organization that exists now keeps
-- Free (true); a new one takes it from the switch below, once, when it's made, and keeps it.
alter table public.organizations add column free_plan boolean not null default false;
update public.organizations set free_plan = true;
comment on column public.organizations.free_plan is
  'Falls back to Free without a paid plan: every organization made before the no-Free cutover '
  '(1 Dec 2026), and any made while Staff → Switches said new sign-ups start on Free.';

-- 2. The switch (one row). 'trial': new sign-ups start on Solo's free month with a card (the
-- default after this deploy). 'free': new sign-ups start on Free, as before. Server-only.
create table public.signup_settings (
  id boolean primary key default true check (id),
  new_signups text not null default 'trial' check (new_signups in ('trial', 'free')),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
insert into public.signup_settings (id, new_signups) values (true, 'trial');

alter table public.signup_settings enable row level security;
create policy "no oauth clients" on public.signup_settings as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

-- Who flipped it, from what to what (CLAUDE.md rule 11).
create table public.signup_settings_changes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  changed_by uuid references auth.users (id) on delete set null,
  before text,
  after text not null check (after in ('trial', 'free'))
);

alter table public.signup_settings_changes enable row level security;
create policy "no oauth clients" on public.signup_settings_changes as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

-- A new organization reads the switch once (personal ones on sign-up, and Create another
-- organization). Nothing passed in can turn Free on: only the switch does.
create or replace function private.organization_free_plan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.free_plan := coalesce(
    (select s.new_signups = 'free' from public.signup_settings s where s.id),
    false
  );
  return new;
end;
$$;

create trigger organizations_free_plan
  before insert on public.organizations
  for each row execute function private.organization_free_plan();

-- 3. The bill: when a subscription ended (Stripe's ended_at), when it was first paid, and when the
-- accounts of an unpaid free month were disconnected (the 3-day sweep, once per ending).
alter table public.org_billing
  add column ended_at timestamptz,
  add column first_paid_at timestamptz,
  add column accounts_released_at timestamptz;

-- Organizations that paid before this: active now, or HighLevel heard trial_converted.
update public.org_billing b
set first_paid_at = b.updated_at
where b.first_paid_at is null
  and (b.status = 'active'
       or exists (select 1 from public.crm_events e
                  where e.organization_id = b.organization_id and e.event = 'trial_converted'));

-- The sweep reads organizations whose plan isn't live and whose accounts are still out there.
create index org_billing_unreleased on public.org_billing (status)
  where accounts_released_at is null and first_paid_at is null;
