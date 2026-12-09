// Extra accounts during the free month (Jason, 30 Nov): what they cost on the first bill and what
// the app says. Pure, safe for client components; the Stripe side is free-month-extras.ts.

import { EXTRAS } from "./plans";
import { dollars } from "./trial-reminder";

const DAY_MS = 86_400_000;

/**
 * Pure: an extra account's cents for the free days from `from` to `until`: $10 a month as a daily
 * rate ($10 × 12 ÷ 365 a day, the app's per-day price), to the second like Stripe's prorations.
 */
export function freeMonthExtraCents(input: { from: Date; until: Date }): number {
  const days = Math.max(0, input.until.getTime() - input.from.getTime()) / DAY_MS;
  return Math.round(((EXTRAS.accountUsd * 100 * 12) / 365) * days);
}

/** Pure: under "Add an account" in the free month. */
export function freeMonthExtraNote(chargeOn: string): string {
  return `Nothing today. It goes on your first bill on ${chargeOn}, for the free days you use it, then $${EXTRAS.accountUsd} a month.`;
}

/** Pure: the line in place after adding or removing one in the free month. */
export function freeMonthExtraDone(delta: 1 | -1, cents: number, chargeOn: string): string {
  if (delta > 0) {
    return `Added: one more platform. Nothing today: ${dollars(cents)} for the free days left goes on your first bill on ${chargeOn}, then $${EXTRAS.accountUsd} a month.`;
  }
  return cents < 0
    ? `Removed one extra platform. ${dollars(-cents)} comes off your first bill on ${chargeOn}.`
    : "Removed one extra platform.";
}
