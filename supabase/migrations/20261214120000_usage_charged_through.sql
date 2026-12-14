-- Usage at cost, "charged through" (owner, 14 Dec; replaces T89's overlap rule): each business
-- keeps the last whole UTC day its usage at cost was charged for. Every charge covers the days
-- after it, so no day is charged twice and a failed charge leaves its days for the next one.
-- Server-only: written by the jobs route with the service role; no client reads or writes it.
create table public.usage_charged_through (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  through date not null,
  updated_at timestamptz not null default now()
);

alter table public.usage_charged_through enable row level security;

create policy "no oauth clients" on public.usage_charged_through as restrictive for all
  to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

-- Start from each business's last successful charge (owner, 14 Dec). Charges before today read
-- Zernio up to the UTC day of the moment before their period ended, both ends included.
-- 'missed' renewals don't count: their usage goes on the next charge.
insert into public.usage_charged_through (tenant_id, through)
select t.id, max(((c.period_end - interval '1 millisecond') at time zone 'utc')::date)
from public.tenants t
join public.usage_charges c on c.organization_id = t.organization_id
where c.status in ('added', 'none')
group by t.id;
