-- Ignore a person (approved 9 Dec, board "Ignore a person").
--
-- An Owner or Admin can ignore one person on one connected account (friends, family, suppliers
-- writing to the business's Instagram or Facebook). Waggle never drafts or sends to them, their
-- messages go to Hidden, and nothing about them reaches Today, the bell or the emails. Nothing
-- changes on the platform.
--
-- 1. inbox_senders (one row per tenant + account + sender_key, 20261126120000_inbox_by_sender)
--    gets who ignored the person and when. Stop ignoring clears ignored_at. Writes stay server
--    side (service role after the role check), like "Move to For you"; members read (RLS as is).
-- 2. inbound_items.ignored_person: the item went to Hidden because its sender was ignored (the
--    Hidden row says "Ignored person", Today leaves it out). Set by a trigger when the status
--    changes, so every path (ingest, the job runner, the Ignore action) marks it the same way;
--    it stays after Stop ignoring (those messages stay hidden), and clears if the item leaves
--    Hidden (Undo).
--
-- Additive only.

-- 1. inbox_senders ----------------------------------------------------------------------------

alter table public.inbox_senders
  add column ignored_at timestamptz,
  add column ignored_by uuid references auth.users (id) on delete set null;

create index inbox_senders_ignored_idx
  on public.inbox_senders (tenant_id, ignored_at desc)
  where ignored_at is not null;

-- 2. inbound_items.ignored_person ------------------------------------------------------------

alter table public.inbound_items
  add column ignored_person boolean not null default false;

create function private.mark_ignored_person()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'ignored' and old.status is distinct from 'ignored' then
    new.ignored_person := new.sender_key is not null and exists (
      select 1 from public.inbox_senders s
      where s.tenant_id = new.tenant_id
        and s.social_account_id = new.social_account_id
        and s.sender_key = new.sender_key
        and s.ignored_at is not null
    );
  elsif new.status is distinct from 'ignored' then
    new.ignored_person := false;
  end if;
  return new;
end;
$$;

create trigger inbound_items_mark_ignored_person
  before update of status on public.inbound_items
  for each row execute function private.mark_ignored_person();
