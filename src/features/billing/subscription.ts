// Reading a Stripe subscription into Waggle's org_billing row. Pure: the shapes below are the
// few fields used, so tests don't need Stripe.

import type { Interval } from "./catalog";
import { EXTRAS, isPaidPlanId, type PaidPlanId } from "./plans";

/** Pure: a Waggle lookup key's plan and interval, or null for anything else (extras, top-ups). */
export function parsePlanKey(
  key: string | null | undefined,
): { plan: PaidPlanId; interval: Interval } | null {
  const m = /^waggle_([a-z]+)_(monthly|yearly)$/.exec(key ?? "");
  if (!m || !isPaidPlanId(m[1])) return null;
  return { plan: m[1], interval: m[2] === "yearly" ? "year" : "month" };
}

/** Pure: whether a lookup key is the extra account price. */
export function isExtraAccountKey(key: string | null | undefined): boolean {
  return /^waggle_extra_account_(monthly|yearly)$/.test(key ?? "");
}

export interface SubscriptionLike {
  id: string;
  status: string;
  customer: string | { id: string };
  cancel_at_period_end: boolean;
  /** Newer API versions cancel by date (the portal sets this, not cancel_at_period_end). */
  cancel_at?: number | null;
  trial_end: number | null;
  /** When the trial started (absent on old fixtures). */
  trial_start?: number | null;
  /** When the subscription ended (cancelled, or expired unpaid). */
  ended_at?: number | null;
  metadata: Record<string, string>;
  items: {
    data: Array<{
      quantity?: number | null;
      current_period_end: number;
      price: { lookup_key: string | null };
    }>;
  };
}

export interface BillingRow {
  stripe_customer_id: string;
  stripe_subscription_id: string;
  plan: PaidPlanId | null;
  billing_interval: Interval | null;
  status: string;
  trial_ends_at: string | null;
  /**
   * How long the free month is: 30 days (the first month free), more with banked referral months.
   * The days offered, not Stripe's trial (which ends at the first charge, 2 to 4 days earlier).
   */
  trial_days: number | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  extra_accounts: number;
  /** When it ended (no Free plan, 30 Nov: the grace before an unpaid free month disconnects). */
  ended_at: string | null;
}

/** Pure: how many free days the subscription's free month offered. */
function freeDaysOf(sub: SubscriptionLike): number | null {
  const offered = Number(sub.metadata?.free_days);
  if (Number.isInteger(offered) && offered > 0 && offered <= 730) return offered;
  return sub.trial_start && sub.trial_end
    ? Math.max(1, Math.round((sub.trial_end - sub.trial_start) / 86_400))
    : null;
}

const iso = (s: number | null | undefined) => (s ? new Date(s * 1000).toISOString() : null);

/** Pure: the org_billing fields a subscription sets. */
export function billingFromSubscription(sub: SubscriptionLike): BillingRow {
  const planItem = sub.items.data.find((i) => parsePlanKey(i.price.lookup_key));
  const parsed = parsePlanKey(planItem?.price.lookup_key);
  const extra = sub.items.data
    .filter((i) => isExtraAccountKey(i.price.lookup_key))
    .reduce((n, i) => n + (i.quantity ?? 1), 0);
  return {
    stripe_customer_id: typeof sub.customer === "string" ? sub.customer : sub.customer.id,
    stripe_subscription_id: sub.id,
    plan: parsed?.plan ?? null,
    billing_interval: parsed?.interval ?? null,
    status: sub.status,
    trial_ends_at: iso(sub.trial_end),
    // The free days offered (metadata free_days, set at checkout since 30 Nov): Stripe's trial
    // itself ends at the first charge, 2 to 4 days before them (first-charge.ts).
    trial_days: freeDaysOf(sub),
    current_period_end: iso(planItem?.current_period_end ?? sub.items.data[0]?.current_period_end),
    cancel_at_period_end: sub.cancel_at_period_end || !!sub.cancel_at,
    extra_accounts: extra,
    ended_at: iso(sub.ended_at),
  };
}

/** Statuses where the plan applies. Past due keeps it while Stripe retries the card. */
export const LIVE_STATUSES = ["trialing", "active", "past_due"] as const;

/** Pure: whether a stored status gives the organization its plan. */
export function planIsLive(status: string | null | undefined): boolean {
  return (LIVE_STATUSES as readonly string[]).includes(status ?? "");
}

/**
 * Pure: whether an organization is paying: a paid plan that's live (trialing, active or past due).
 * A live Stripe subscription always has a card: checkout takes one. Free, cancelled or
 * never-subscribed organizations aren't. Give a month, get a month is only for paying Owners
 * (Pricing Bible: "Both sides need a card on a paid plan").
 */
export function isPayingBill(
  bill: { plan: string | null; status: string | null } | null | undefined,
): boolean {
  return !!bill && isPaidPlanId(bill.plan) && planIsLive(bill.status);
}

/**
 * Pure: whether extra replies (200 for $15, by hand or automatically) can be bought (Jason,
 * 30 Nov): on Solo or Team, paid or in the free month (trialing), charged right away as on any
 * plan. Never on Free (no live paid plan): Free upgrades to Solo or Team instead.
 */
export function topUpsAllowed(
  bill: { plan: string | null; status: string | null } | null | undefined,
): boolean {
  return isPayingBill(bill);
}

/**
 * Pure: last month's unused top-up replies that carry into this month (they last one month).
 * Plan replies are used first, then top-ups.
 */
export function carriedReplies(lastMonth: {
  planReplies: number;
  topUpReplies: number;
  used: number;
}): number {
  const fromTopUps = Math.max(0, lastMonth.used - lastMonth.planReplies);
  return Math.max(0, lastMonth.topUpReplies - fromTopUps);
}

/** Pure: whether an automatic top-up may run now (opt-in, at most twice a month). */
export function autoTopUpAllowed(on: boolean, automaticThisMonth: number): boolean {
  return on && automaticThisMonth < EXTRAS.autoTopUp.maxPerMonth;
}
