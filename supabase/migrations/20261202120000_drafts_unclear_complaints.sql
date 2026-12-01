-- Drafts for unclear messages and complaints (board "Drafts for unclear messages and complaints",
-- approved 2 Dec). They still come to the owner and never go out on their own, but with "Ask me
-- first" a suggested reply waits for the owner's OK. policy() never auto-sends them, even if a row
-- says 'auto' (features/approvals/policy.ts); the settings offer only Off and Ask me first.
--
-- 1. On for everyone (Febron, 2 Dec): every tenant's complaint and unclear rows that are 'off'
--    become 'approve'. Changes are audited per tenant in audit_log (actor 'system').
-- 2. New tenants get complaint = approve, unclear = approve (faq, lead, spam as before).
-- 3. A complaint or unclear message with a suggested reply waiting (awaiting_approval) still
--    emails the owner right away, as the escalation it was before (the same alert, one per item).

-- 1. Existing tenants ----------------------------------------------------------------------------
with changed as (
  update public.autonomy_settings
     set mode = 'approve'
   where category in ('complaint', 'unclear')
     and mode = 'off'
  returning tenant_id, category
)
insert into public.audit_log (tenant_id, action, actor, details)
select tenant_id, 'autonomy_mode_changed', 'system',
       jsonb_build_object('category', category, 'from', 'off', 'to', 'approve',
                          'reason', 'drafts_unclear_complaints')
  from changed;

-- 2. New tenants ---------------------------------------------------------------------------------
create or replace function private.create_default_autonomy_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.autonomy_settings (tenant_id, category, mode)
  values
    (new.id, 'faq', 'approve'),
    (new.id, 'lead', 'approve'),
    (new.id, 'complaint', 'approve'),
    (new.id, 'spam', 'off'),
    (new.id, 'unclear', 'approve')
  on conflict (tenant_id, category) do nothing;
  return new;
end;
$$;

-- 3. The owner still hears about it right away ---------------------------------------------------
create trigger inbound_items_owner_call_alert
after update of status on public.inbound_items
for each row
when (new.status = 'awaiting_approval'
      and old.status is distinct from new.status
      and new.category in ('complaint', 'unclear'))
execute function private.enqueue_escalation_alert();
