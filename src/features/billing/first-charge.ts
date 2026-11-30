// When the free month's first charge happens (Jason, 30 Nov): two days before the free month
// ends; when that day is a Saturday or Sunday, the Friday before. Counted in the business's time
// zone (the Owner's, as the browser reported it; US Eastern when unknown, like the promotions),
// at 10:00 there, so Stripe's invoice (finalized about an hour after the trial ends) is paid on
// that business day.
//
// Stripe charges a subscription's first invoice when its trial ends, so this moment is the
// subscription's trial_end (Checkout: subscription_data.trial_end, which "has to be at least 48
// hours in the future"; docs.stripe.com/api/checkout/sessions/create). The paid month then runs
// from that day, and the plan renews on that day of the month from then on. Pure.

import { validTimeZone, wallDateIn, wallTimeToUtc } from "@/lib/time/zone";
import { PROMO_TIME_ZONE } from "./promotions";

/** How many days before the free month's end the first charge is taken. */
export const CHARGE_DAYS_BEFORE_END = 2;
/** The hour (business time) the free days end and Stripe starts the first invoice. */
export const CHARGE_HOUR = 10;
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

/** Pure: when the first charge is taken for a free month of `freeDays` starting at `start`. */
export function firstChargeAt(input: { start: Date; freeDays: number; timeZone: string }): Date {
  const end = new Date(input.start.getTime() + input.freeDays * DAY_MS);
  const d = wallDateIn(end, input.timeZone);
  // The calendar day two days earlier (Date.UTC rolls the month), and its weekday.
  const day = d.day - CHARGE_DAYS_BEFORE_END;
  const weekday = new Date(Date.UTC(d.year, d.month - 1, day)).getUTCDay();
  const back = weekday === 6 ? 1 : weekday === 0 ? 2 : 0;
  return wallTimeToUtc(
    { year: d.year, month: d.month, day: day - back, hour: CHARGE_HOUR },
    input.timeZone,
  );
}

/**
 * Pure: the free month's trial_end for Stripe Checkout (Unix seconds), or null when it would be
 * less than 3 days away (Stripe needs 48 hours, and a Checkout page stays open up to a day): the
 * checkout then uses trial_period_days as before.
 */
export function checkoutTrialEnd(input: {
  now: Date;
  freeDays: number;
  timeZone: string;
}): number | null {
  if (!(input.freeDays > 0)) return null;
  const at = firstChargeAt({ start: input.now, freeDays: input.freeDays, timeZone: input.timeZone });
  if (at.getTime() - input.now.getTime() < 3 * DAY_MS) return null;
  return Math.floor(at.getTime() / 1000);
}
