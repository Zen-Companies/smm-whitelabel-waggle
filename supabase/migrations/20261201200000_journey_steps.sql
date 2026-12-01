-- P0 D2 (launch plan, 1 Dec): each step from sign-up to card, per person, including before a
-- business exists. The audit log needs a business (tenant), so steps before one were lost:
-- 16 of 41 sign-ups stopped before setup and nothing showed where.
--
-- Written by the server only (service role). Nobody reads it through the Data API: RLS is on
-- with no policies. Staff → Customers reads it with the service client.
-- Connect tries are not repeated here: connect_attempts already keeps each one.

create table public.journey_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  organization_id uuid references public.organizations (id) on delete cascade,
  tenant_id uuid references public.tenants (id) on delete set null,
  step text not null check (step ~ '^[a-z_]{2,40}$'),
  details jsonb not null default '{}'::jsonb,
  -- Steps that count once (a screen's first view, the first approved reply) carry a key.
  once_key text check (once_key is null or char_length(once_key) <= 120),
  at timestamptz not null default now()
);

-- NULL keys are distinct, so repeatable steps never collide.
create unique index journey_steps_once on public.journey_steps (user_id, once_key);
create index journey_steps_user_at on public.journey_steps (user_id, at);
create index journey_steps_step_at on public.journey_steps (step, at);

alter table public.journey_steps enable row level security;
create policy "no oauth clients" on public.journey_steps as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
revoke all on public.journey_steps from anon, authenticated;
