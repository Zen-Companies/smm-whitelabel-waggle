// When the free month's first charge happens (Febron, 3 Dec): the free month runs its full 30 days
// (or the longer free days a friend or a promotion gives) and the first charge is taken when they
// end, so Stripe's Checkout says "30 days free" like the ads and the site. It replaces 30 Nov's
// "two days before the end, a weekend moved to the Friday before", which Checkout showed as
// "27 days free". Stripe charges the first invoice when the trial ends (trial_period_days). Pure.

import { validTimeZone } from "@/lib/time/zone";
import { PROMO_TIME_ZONE } from "./promotions";

/** US Eastern, as for the promotions' dates. */
export const BUSINESS_ZONE_DEFAULT = PROMO_TIME_ZONE;

const DAY_MS = 86_400_000;

/** Pure: the first real time zone given (not UTC, which is what an unknown browser reports). */
export function businessZone(...zones: Array<string | null | undefined>): string {
  for (const z of zones) {
    const v = validTimeZone(z);
    if (v !== "UTC") return v;
  }
  return BUSINESS_ZONE_DEFAULT;
}

/**
 * Pure: when the first charge is taken for a free month of `freeDays` starting at `start`: when
 * the free days end. `timeZone` is kept for the callers that show the day in the business's zone.
 */
export function firstChargeAt(input: { start: Date; freeDays: number; timeZone?: string }): Date {
  return new Date(input.start.getTime() + Math.max(0, input.freeDays) * DAY_MS);
}
