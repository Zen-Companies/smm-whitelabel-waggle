-- Quiet accounts, part 4 (board "Quiet accounts: the whole flow", column "7 · Results email",
-- approved 4 Dec). Additive only.
--
-- One email to the business's Owners right after the read, for the quiet and new paths only
-- (busy owners later, decided 4 Dec), sent by the jobs route. Once per business: the job claims
-- it (results_email_state null → 'sending') before sending, then settles it as 'sent' or
-- 'skipped' (no Owner, opted out of check-in emails, no read); a failed send frees the claim so a
-- later run retries (the mailer's idempotency key keeps anyone from getting it twice).
-- results_email_at: when it was claimed or settled. On tenants (RLS as before); written by the
-- app with the service role only (no new grant). Audited (results_email_sent,
-- results_email_skipped). Never holds message text.

alter table public.tenants
  add column results_email_state text
    check (results_email_state in ('sending', 'sent', 'skipped')),
  add column results_email_at timestamptz;

-- The job's lookup: quiet and new paths not handled yet, newest reads.
create index tenants_results_email_due on public.tenants (read_path_at)
  where results_email_state is null and read_path in ('quiet', 'new');
