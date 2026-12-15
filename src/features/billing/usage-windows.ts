// Usage at cost, the windows each charge covers (T89 safety rails A1–A3, 13 Dec). Pure, so the
// rules are tested without Stripe or the database.

/** A stretch of time, in Unix seconds (end excluded). */
export interface UsageWindow {
  start: number;
  end: number;
}

/** What a deleted subscription needs for its final charge (Stripe's own fields). */
export interface EndedSubscription {
  trial_end?: number | null;
  ended_at?: number | null;
  items: { data: Array<{ current_period_start?: number | null }> };
}

/**
 * A1: the window a paid plan's final usage charge covers when it ends, or null. From the start of
 * its last billing period (nothing billed it: no renewal invoice comes after a cancel) to when it
 * ended. A free month cancelled before its first invoice is `trial_end`'s, not this one's.
 */
export function finalUsageWindow(sub: EndedSubscription): UsageWindow | null {
  const ended = sub.ended_at;
  if (!ended) return null;
  if (sub.trial_end && ended <= sub.trial_end) return null;
  const start = sub.items.data.find((i) => i.current_period_start)?.current_period_start ?? null;
  if (!start || start >= ended) return null;
  return { start, end: ended };
}

/** `date` plus `months` calendar months, kept on the same day or the month's last (Jan 31 → Feb 28). */
export function addMonths(date: Date, months: number): Date {
  const out = new Date(date.getTime());
  const day = out.getUTCDate();
  out.setUTCDate(1);
  out.setUTCMonth(out.getUTCMonth() + months);
  const last = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
  out.setUTCDate(Math.min(day, last));
  return out;
}

/**
 * A3: the finished months of a yearly plan's current year, each charged on its own invoice. The
 * twelfth month is left to the yearly renewal invoice (which then covers only what's left).
 */
export function yearlyMonthWindows(periodEnd: Date, now: Date): UsageWindow[] {
  const yearStart = addMonths(periodEnd, -12);
  const out: UsageWindow[] = [];
  for (let k = 1; k <= 11; k++) {
    const end = addMonths(yearStart, k);
    if (end.getTime() > now.getTime()) break;
    out.push({
      start: Math.floor(addMonths(yearStart, k - 1).getTime() / 1000),
      end: Math.floor(end.getTime() / 1000),
    });
  }
  return out;
}

/** The latest finished month of a yearly plan's current year, or null in its first month. */
export function latestYearlyMonth(periodEnd: Date, now: Date): UsageWindow | null {
  return yearlyMonthWindows(periodEnd, now).at(-1) ?? null;
}

/**
 * The month of a yearly plan's year that `now` is in (Your plan → Usage at cost, 14 Dec): its
 * usage is charged when that month ends. Null outside the year.
 */
export function currentYearlyMonth(periodEnd: Date, now: Date): UsageWindow | null {
  const yearStart = addMonths(periodEnd, -12);
  for (let k = 0; k < 12; k++) {
    const start = addMonths(yearStart, k);
    const end = addMonths(yearStart, k + 1);
    if (start.getTime() <= now.getTime() && now.getTime() < end.getTime()) {
      return { start: Math.floor(start.getTime() / 1000), end: Math.floor(end.getTime() / 1000) };
    }
  }
  return null;
}

// "Charged through" (owner, 14 Dec, replacing uncoveredStart): each business keeps the last whole
// UTC day its usage at cost was charged for. Every charge covers whole days from the day after it
// to the charge's last day, so no day is charged twice (Zernio's usage report counts whole UTC
// days, both ends included: docs.zernio.com/usage/get-usage) and none is skipped (a charge that
// fails doesn't move the date, so the next one covers it).

/** A UTC day, "2026-12-14". */
export type Day = string;

/** Pure: the UTC day of an instant. */
export const dayOf = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);

/** Pure: `day` plus `n` days. */
export function addDays(day: Day, n: number): Day {
  return dayOf(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000);
}

export type UsageKind = "invoice" | "trial_end" | "final" | "monthly";

/**
 * Pure: the last whole day a charge covers. A plan that goes on (a renewal, a yearly plan's
 * month) stops the day before its period ends: that day belongs to the next charge. A plan that
 * ended (a cancel, a free month that ended) includes its last day: no charge comes after it.
 */
export function lastChargeDay(kind: UsageKind, periodEndMs: number): Day {
  const ends = kind === "final" || kind === "trial_end";
  return ends ? dayOf(periodEndMs - 1) : addDays(dayOf(periodEndMs), -1);
}

/** Zernio's usage report spans at most 366 days. */
const MAX_DAYS = 366;

/**
 * Pure: the days one business is charged for, or null when nothing is left. From the day after
 * its "charged through" date, or `firstDay` when it was never charged; to `lastDay`.
 */
export function chargeDays(
  through: Day | null,
  firstDay: Day,
  lastDay: Day,
): { from: Day; to: Day } | null {
  let from = through ? addDays(through, 1) : firstDay;
  const earliest = addDays(lastDay, -(MAX_DAYS - 1));
  if (from < earliest) from = earliest;
  return from <= lastDay ? { from, to: lastDay } : null;
}

/** Below this, usage at cost on its own invoice waits for the next charge (owner, 14 Dec). */
export const OWN_INVOICE_MIN_CENTS = 100;

/**
 * Pure: whether a charge waits instead of going on its own invoice. A renewal invoice in draft
 * always gets its lines (no extra fee). A plan that ended is always charged: it's the last chance.
 * Otherwise (a yearly plan's month, a renewal Stripe finalized first) under $1 waits: the date
 * doesn't move, so the next charge includes it.
 */
export function waitsForMore(kind: UsageKind, ownInvoice: boolean, cents: number): boolean {
  if (!ownInvoice || kind === "final" || kind === "trial_end") return false;
  return cents < OWN_INVOICE_MIN_CENTS;
}
