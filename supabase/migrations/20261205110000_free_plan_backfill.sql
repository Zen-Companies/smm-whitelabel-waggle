-- Onboarding fix 7 (4 Dec): organizations stuck on the old card-first start. Data only, additive,
-- idempotent (a second run finds nothing: it only touches free_plan = false).
--
-- organizations.free_plan is read once, when an organization is made (20261201090000_no_free_plan).
-- "Free is back" (20261201210000_free_plan_back) flipped the switch for new sign-ups but left the
-- organizations made in between on the card-first start; unpaid ones still hit the card wall.
-- Production had 3 such organizations, none with a business yet.
--
-- Which organizations: free_plan false, not closed, made in the window the switch said 'trial'
-- after the cutover, and with no subscription at all (no Stripe subscription id, and no
-- trialing / active / past due status). The window, conservatively:
--   * from 2026-12-01 00:00 UTC (every organization older than the cutover was set to Free by it);
--   * to the first time the switch went back to 'free' (signup_settings_changes, the row Free is
--     back wrote; production: 2026-12-02 13:23 UTC); without that row, 2026-12-02 12:00 UTC. A
--     Staff flip to 'trial' after that was on purpose and its organizations stay as they are.
--
-- Audit: an audit_log row per organization against its first business when it has one (audit_log
-- is per business). An organization without a business has no business to write it against;
-- the change is recorded by this migration (and the count raised as a notice when it runs).

do $$
declare
  v_starts constant timestamptz := timestamptz '2026-12-01 00:00:00+00';
  v_cap constant timestamptz := timestamptz '2026-12-02 12:00:00+00';
  v_ends timestamptz;
  v_count integer;
begin
  select coalesce(min(c.created_at), v_cap)
    into v_ends
    from public.signup_settings_changes c
   where c.after = 'free'
     and c.created_at >= v_starts;

  create temporary table fix7_orgs on commit drop as
  select o.id
    from public.organizations o
   where o.free_plan = false
     and o.closed_at is null
     and o.created_at >= v_starts
     and o.created_at < v_ends
     and not exists (
       select 1 from public.org_billing b
        where b.organization_id = o.id
          and (b.stripe_subscription_id is not null
               or b.status in ('active', 'trialing', 'past_due'))
     );

  update public.organizations o
     set free_plan = true
    from fix7_orgs f
   where o.id = f.id
     and o.free_plan = false;
  get diagnostics v_count = row_count;

  insert into public.audit_log (tenant_id, action, actor, details)
  select distinct on (t.organization_id)
         t.id, 'org.free_plan_backfilled', 'system',
         jsonb_build_object('orgId', t.organization_id, 'reason', 'fix7_card_first_window')
    from public.tenants t
    join fix7_orgs f on f.id = t.organization_id
   order by t.organization_id, t.created_at;

  raise notice 'fix 7: % organization(s) moved to the no-card start (window % to %)',
    v_count, v_starts, v_ends;
end;
$$;
