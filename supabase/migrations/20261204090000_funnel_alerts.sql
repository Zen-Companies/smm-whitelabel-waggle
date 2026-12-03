-- Funnel drop-off alerts: an outbox of owner alerts to post to Roam, and the watcher's own state
-- (start time, flood guard, last summary). Written by the server only (service role). Nobody reads
-- either table through the Data API: RLS is on with no policies.
--
-- subject_key already includes the kind (`${kind}:${organizationId ?? userId}`), so a unique
-- subject_key means at most one alert per owner per kind, ever. A row whose post failed 5 times
-- becomes 'failed' and is not retried.

create table public.funnel_alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  subject_key text not null,
  organization_id uuid references public.organizations (id) on delete set null,
  tenant_id uuid references public.tenants (id) on delete set null,
  user_id uuid references auth.users (id) on delete set null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'rolled_up', 'failed')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts int not null default 0,
  last_error text,
  unique (subject_key)
);

create index funnel_alerts_status_created on public.funnel_alerts (status, created_at);

create table public.funnel_watch_state (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.funnel_alerts enable row level security;
create policy "no oauth clients" on public.funnel_alerts as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
revoke all on public.funnel_alerts from anon, authenticated;

alter table public.funnel_watch_state enable row level security;
create policy "no oauth clients" on public.funnel_watch_state as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
revoke all on public.funnel_watch_state from anon, authenticated;
