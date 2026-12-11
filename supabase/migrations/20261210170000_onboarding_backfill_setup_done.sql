-- Onboarding audit (owner, 10 Dec): only Finish later, Go to my home and the first win end
-- onboarding now, and the gate reads onboarding_done_at alone. Businesses that already finished
-- setup (setup_done_at) under the old rule but never got onboarding_done_at would be sent back to
-- setup on every visit. Mark them done as "existing", once, with an audit row each.
with done as (
  update public.tenants
     set onboarding_done_at = setup_done_at,
         onboarding_done_how = 'existing'
   where onboarding_done_at is null
     and setup_done_at is not null
     and offboarded_at is null
  returning id
)
insert into public.audit_log (tenant_id, action, actor, details)
select id, 'onboarding_done', 'system', '{"how":"existing","via":"migration 20261210170000"}'::jsonb
  from done;
