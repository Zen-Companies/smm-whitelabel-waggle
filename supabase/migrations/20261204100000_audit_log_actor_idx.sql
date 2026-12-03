-- Funnel drop-off alerts: the minute job reads each recent owner's own audit rows
-- (audit_log.actor = their user id, created_at in the watcher's window). audit_log was indexed
-- only by (tenant_id, created_at) and item_id, so that read scanned the table every minute.
create index if not exists audit_log_actor_created_at_idx
  on public.audit_log (actor, created_at);
