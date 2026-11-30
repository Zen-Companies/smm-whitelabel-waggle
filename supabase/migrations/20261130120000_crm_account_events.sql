-- Three CRM events for Walter's HighLevel (30 Nov): email_changed, cancel_undone, account_deleted,
-- and waggle_pay_link on payment_failed.
--
-- 1. account_deleted must still reach HighLevel after the login or the organization is gone, so
--    its row no longer disappears with them: user_id keeps the id without a foreign key (the sender
--    reads the email stored on the row when the login is gone; every other row of a deleted login
--    is still removed with it, by the trigger in 4), and organization_id is cleared instead of
--    deleting the row.
-- 2. email_changed is queued by the database the moment a login's email actually changes (after
--    the confirmation link, or a change made by our team), so no path can miss it. The old address
--    rides on the row; the sender moves the HighLevel contact to the new one.

alter table public.crm_events drop constraint if exists crm_events_user_id_fkey;

alter table public.crm_events drop constraint if exists crm_events_organization_id_fkey;
alter table public.crm_events
  add constraint crm_events_organization_id_fkey
  foreign key (organization_id) references public.organizations (id) on delete set null;

create or replace function private.queue_crm_email_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  -- The login's personal organization (the one its sign-up was sent with), else one it owns.
  select id into v_org from public.organizations where personal_of = new.id limit 1;
  if v_org is null then
    select organization_id into v_org from public.organization_members
    where user_id = new.id and role = 'owner'
    order by created_at limit 1;
  end if;
  insert into public.crm_events (organization_id, user_id, event, details, dedupe_key)
  values (
    v_org,
    new.id,
    'email_changed',
    jsonb_build_object('old_email', old.email),
    'email_changed:' || (extract(epoch from clock_timestamp()) * 1000000)::bigint || ':' || new.id
  )
  on conflict (dedupe_key) do nothing;
  return new;
exception when others then
  -- Never block the email change itself: the CRM is told on a best-effort basis.
  raise warning 'crm: queueing email_changed failed (%)', sqlstate;
  return new;
end;
$$;

revoke all on function private.queue_crm_email_changed() from public;

drop trigger if exists crm_email_changed on auth.users;
create trigger crm_email_changed
  after update of email on auth.users
  for each row
  when (old.email is not null and new.email is not null
        and lower(old.email) is distinct from lower(new.email))
  execute function private.queue_crm_email_changed();

-- 3. waggle_pay_link (30 Nov): payment_failed carries Stripe's hosted invoice page for the unpaid
--    invoice, so the owner can pay with a new card without signing in. Stored from
--    invoice.payment_failed (database only, rule 3); the sender uses it only when it is the
--    invoice the failed subscription points at.
alter table public.org_billing
  add column if not exists pay_link text,
  add column if not exists pay_link_invoice text;

-- 4. Everything but account_deleted still goes with the login, as before: only that event has to
--    outlive it (the foreign key's cascade, kept for every other row).
create or replace function private.crm_events_drop_with_login()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.crm_events where user_id = old.id and event <> 'account_deleted';
  return old;
end;
$$;

revoke all on function private.crm_events_drop_with_login() from public;

drop trigger if exists crm_events_drop_with_login on auth.users;
create trigger crm_events_drop_with_login
  after delete on auth.users
  for each row
  execute function private.crm_events_drop_with_login();
