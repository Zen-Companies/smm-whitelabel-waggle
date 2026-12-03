-- HighLevel refused events that carried the SMS setting (3 Dec): since the 2 Dec release, contact
-- updates sent `dndSettings.sms`, which HighLevel rejects ("dndSettings.property sms should not
-- exist"; it takes `SMS`). They were marked failed and never retried, so Walter's workflows never
-- saw those owners (4 phone_saved, 1 account_connected in production on 3 Dec). The sender now
-- sends `SMS` and, if refused again, sends the event without it. Put them back in the queue once;
-- the next minute job sends them with the owner's current details. Only those failures.

update public.crm_events
set status = 'pending',
    attempts = 0,
    next_attempt_at = null,
    last_error = null
where status = 'failed'
  and last_error like '%dndSettings%';
