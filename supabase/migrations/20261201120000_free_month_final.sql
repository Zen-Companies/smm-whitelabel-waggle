-- The free month's final rules (Jason, 30 Nov): the free month is the full plan, extra accounts
-- during it go on the first bill (prorated for the free days used), and the card is checked at
-- sign-up (a $1 hold, released; no prepaid cards). Additive only; org_billing keeps its RLS
-- (on, no policies: server only).

alter table public.org_billing
  -- When the free month's card passed the check (funding not prepaid, $1 hold placed and
  -- released). Null on a trialing subscription: not checked yet (the return from Checkout, or the
  -- jobs route within minutes, does it).
  add column card_checked_at timestamptz,
  -- The last time a card was refused for the free month, and why (prepaid, declined,
  -- needs_action, no_card). The locked screen says so in place until another card starts it.
  add column card_refused_at timestamptz,
  add column card_refused_reason text
    check (card_refused_reason in ('prepaid', 'declined', 'needs_action', 'no_card')),
  -- Subscriptions cancelled because their card was refused: their Stripe events are ignored, so a
  -- late event never brings a refused free month back.
  add column card_refused_subscriptions text[] not null default '{}',
  -- Extra accounts during the free month: what is waiting on the first bill (cents), the sum of
  -- the pending invoice items Waggle added (positive when added, negative when removed).
  add column trial_extra_cents integer not null default 0;

-- Existing trials and plans keep exactly what they have (rule 6): their cards count as checked.
update public.org_billing
set card_checked_at = now()
where stripe_subscription_id is not null;
