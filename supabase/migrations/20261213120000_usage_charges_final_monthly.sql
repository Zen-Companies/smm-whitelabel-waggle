-- T89 safety rails (docs/plans/phone-self-serve.md, 13 Dec): usage at cost is also charged when a
-- paid plan ends ('final') and every month for yearly plans ('monthly'), each on its own invoice.
-- A renewal invoice Stripe finalized first now gets its own invoice too (no new kind: 'invoice').
alter table public.usage_charges drop constraint usage_charges_kind_check;
alter table public.usage_charges add constraint usage_charges_kind_check
  check (kind in ('invoice', 'trial_end', 'final', 'monthly'));
