-- Which ad brought a paying customer (14 Dec). One row per login, written once at sign-up: the
-- first tagged link's utm_*, the ad click ids and the page they landed on. Until now the tags sat
-- only inside the CRM queue (crm_events.details.utm), with no click id or landing page.
--
-- Written by the server only (service role); nobody reads it through the Data API. It goes with
-- the login.

create table public.signup_sources (
  user_id uuid primary key references auth.users (id) on delete cascade,
  recorded_at timestamptz not null default now(),
  utm_source text check (char_length(utm_source) <= 200),
  utm_medium text check (char_length(utm_medium) <= 200),
  utm_campaign text check (char_length(utm_campaign) <= 200),
  utm_content text check (char_length(utm_content) <= 200),
  ref_code text check (char_length(ref_code) <= 200),
  landing_path text check (char_length(landing_path) <= 200),
  gclid text check (char_length(gclid) <= 500),
  fbclid text check (char_length(fbclid) <= 500)
);

alter table public.signup_sources enable row level security;
create policy "no oauth clients" on public.signup_sources as restrictive for all to authenticated, anon
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
revoke all on public.signup_sources from anon, authenticated;

-- Sign-ups since 18 Nov: their first tags are on the CRM's signed_up event. Click ids and landing
-- pages were never kept, so those stay empty. An event without tags is a row without tags.
insert into public.signup_sources
  (user_id, recorded_at, utm_source, utm_medium, utm_campaign, utm_content, ref_code)
select e.user_id, e.created_at,
  left(nullif(u.utm ->> 'utm_source', ''), 200), left(nullif(u.utm ->> 'utm_medium', ''), 200),
  left(nullif(u.utm ->> 'utm_campaign', ''), 200), left(nullif(u.utm ->> 'utm_content', ''), 200),
  left(nullif(u.utm ->> 'ref_code', ''), 200)
from public.crm_events e
cross join lateral (
  select case when e.details ->> 'utm' is json object then (e.details ->> 'utm')::jsonb end as utm
) u
where e.event = 'signed_up'
  and exists (select 1 from auth.users a where a.id = e.user_id)
order by e.created_at
on conflict (user_id) do nothing;

-- The report. `level` = 'campaign' is one row per source and campaign; 'ad' splits each campaign
-- by utm_content (the ad). Read one level at a time: adding both counts everyone twice.
--
-- A sign-up is a login's own (personal) organization, plus any other it created. When a login is
-- deleted its tags go with it but its organization stays for a while, so it shows as
-- "(login deleted)" instead of vanishing from the totals. Left out: organizations holding a test
-- brand, and people who came to join someone's team and have no business of their own.
--   signups           everyone who signed up
--   connected_social  connected at least one social account, even if disconnected since
--   card_trials       started a free month through Stripe, which takes the card
--   paid              paid at least once (org_billing.first_paid_at), even if cancelled since
create view public.signup_source_report with (security_invoker = true) as
with people as (
  select id as signup_id, personal_of as user_id
  from public.organizations
  where personal_of is not null or created_by is null
),
owned as (
  select p.signup_id, o.id as organization_id
  from people p
  join public.organizations o on o.id = p.signup_id or o.created_by = p.user_id
),
brands as (
  select w.signup_id, t.id as tenant_id, t.is_test
  from owned w join public.tenants t on t.organization_id = w.organization_id
),
signups as (
  select
    case
      when p.user_id is null then '(login deleted)'
      when s.user_id is null then '(not recorded)'
      when s.utm_source is not null then lower(s.utm_source)
      when s.gclid is not null then 'google (click id only)'
      when s.ref_code is not null then '(referral)'
      when s.fbclid is not null then 'facebook or instagram (click id only)'
      else '(no link tags)'
    end as source,
    coalesce(lower(s.utm_campaign), '(none)') as campaign,
    coalesce(lower(s.utm_content), '(none)') as ad,
    exists (
      select 1 from brands b join public.social_accounts a on a.tenant_id = b.tenant_id
      where b.signup_id = p.signup_id
    ) as connected,
    exists (
      select 1 from owned w join public.org_billing b on b.organization_id = w.organization_id
      where w.signup_id = p.signup_id
        and b.stripe_subscription_id is not null and b.trial_ends_at is not null
    ) as card_trial,
    exists (
      select 1 from owned w join public.org_billing b on b.organization_id = w.organization_id
      where w.signup_id = p.signup_id and b.first_paid_at is not null
    ) as paid
  from people p
  left join public.signup_sources s on s.user_id = p.user_id
  where not exists (select 1 from brands b where b.signup_id = p.signup_id and b.is_test)
    and (
      exists (select 1 from brands b where b.signup_id = p.signup_id)
      or not exists (
        select 1 from public.organization_invites i where i.accepted_by = p.user_id
      )
    )
)
select
  case when grouping(ad) = 1 then 'campaign' else 'ad' end as level,
  source,
  campaign,
  ad,
  count(*) as signups,
  count(*) filter (where connected) as connected_social,
  count(*) filter (where card_trial) as card_trials,
  count(*) filter (where paid) as paid
from signups
group by grouping sets ((source, campaign), (source, campaign, ad));

revoke all on public.signup_source_report from anon, authenticated;
grant select on public.signup_source_report to service_role;
