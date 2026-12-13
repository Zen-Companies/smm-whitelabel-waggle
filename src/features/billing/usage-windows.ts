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

/**
 * Where a charge's window really starts: after every charge already settled inside it (a yearly
 * renewal after its monthly charges, a final charge after them). Null when nothing is left.
 */
export function uncoveredStart(window: UsageWindow, settled: UsageWindow[]): number | null {
  let start = window.start;
  for (const s of settled) {
    if (s.end > window.start && s.start < window.end && s.end > start) start = s.end;
  }
  return start < window.end ? start : null;
}
