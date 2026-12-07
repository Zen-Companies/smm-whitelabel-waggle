-- Calmer email summaries (owner, 7 Dec: "tone it down").
-- 1. A new choice, "Twice a day" (8 AM and 5 PM in the business's time zone), and the default for
--    everyone who never picked one (production: every owner was on the old default, every hour).
-- 2. No summary between 9 PM and 7 AM local (in the app, features/alerts/digest.ts).
-- 3. Messages from the first 30-day read (inbound_items.catch_up_id) raise no escalation alert:
--    the owner is looking at them in onboarding already.
-- Additive. Right away, Every hour and Every 2 hours stay as choices.

alter table public.email_settings drop constraint if exists email_settings_default_frequency_check;
alter table public.email_settings
  add constraint email_settings_default_frequency_check
  check (default_frequency in ('now', 'twice_daily', 'hourly', 'two_hours'));
alter table public.email_settings alter column default_frequency set default 'twice_daily';
-- Only the untouched old default moves; a default staff chose on purpose stays.
update public.email_settings set default_frequency = 'twice_daily' where default_frequency = 'hourly';

alter table public.notification_prefs drop constraint if exists notification_prefs_email_frequency_check;
alter table public.notification_prefs
  add constraint notification_prefs_email_frequency_check
  check (email_frequency in ('now', 'twice_daily', 'hourly', 'two_hours'));

create or replace function private.enqueue_escalation_alert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- From the first 30-day read: shown in onboarding, never emailed.
  if new.catch_up_id is not null then
    return null;
  end if;
  insert into public.alerts (tenant_id, kind, item_id, details, dedupe_key)
  values (new.tenant_id, 'escalation', new.id,
          jsonb_build_object('status', new.status, 'from', old.status, 'category', new.category),
          'escalation:' || new.id)
  on conflict (dedupe_key) do nothing;
  return null;
end;
$$;
