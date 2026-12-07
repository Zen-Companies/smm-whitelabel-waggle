// Step 5's free-month offer (board "Your next 3 posts: the free-month offer", Option A, chosen
// 4 Dec): "Let these 3 go out on their own", one line for when they go out, the platforms they go
// to, and the first charge day. Pure, tested; client-safe.

import {
  savedPostTaken,
  WEEKDAY_LONG,
  weekdayOf,
  type PlanTime,
  type SavedPostState,
} from "./next-posts";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** "2026-12-09" → "9 Dec". */
const dayMonth = (day: string): string => {
  const [, m, d] = day.split("-").map(Number);
  return `${d} ${MONTHS[m - 1] ?? ""}`;
};

/** "20:00" → "8 PM", "07:30" → "7:30 AM". */
const hourWords = (time: string): string => {
  const [h, mi] = time.split(":").map(Number);
  const clock = `${h % 12 === 0 ? 12 : h % 12}${mi ? `:${String(mi).padStart(2, "0")}` : ""}`;
  return `${clock} ${h < 12 ? "AM" : "PM"}`;
};

/**
 * Pure: when the posts go out, in one line, as the owner's clock says it (the saved days and times
 * are already in the zone they were planned in). The same weekday and time for all: "Every
 * Wednesday at 8 PM, starting 9 Dec". One or two weekdays: "Tuesdays and Fridays at your best
 * hours, starting 8 Dec" ("at good hours" when not from the best hours). Otherwise: "3 posts from
 * 8 Dec, at your best hours". Never the list of dates.
 */
export function scheduleLine(times: readonly PlanTime[], best: boolean): string {
  if (!times.length) return "";
  const sorted = [...times].sort((a, b) =>
    `${a.day} ${a.time}`.localeCompare(`${b.day} ${b.time}`),
  );
  const start = dayMonth(sorted[0].day);
  const hours = best ? "at your best hours" : "at good hours";
  const weekdays = [...new Set(sorted.map((t) => weekdayOf(t.day)))].sort((a, b) => a - b);
  const oneTime = sorted.every((t) => t.time === sorted[0].time);
  if (weekdays.length === 1 && oneTime) {
    return `Every ${WEEKDAY_LONG[weekdays[0]]} at ${hourWords(sorted[0].time)}, starting ${start}`;
  }
  if (weekdays.length <= 2) {
    const names = weekdays.map((d) => `${WEEKDAY_LONG[d]}s`).join(" and ");
    return `${names} ${hours}, starting ${start}`;
  }
  return `${sorted.length} posts from ${start}, ${hours}`;
}

/** Pure: the schedule line for the saved posts still to go out (all of them when none is left). */
export function offerSchedule(
  saved: readonly (PlanTime & SavedPostState & { bestHours: boolean })[],
): string {
  const open = saved.filter((p) => !savedPostTaken(p));
  return scheduleLine(open.length ? open : saved, saved[0]?.bestHours ?? false);
}

/** Pure: "8 Jan", the day `at` falls on in `timeZone` (UTC when the zone isn't known). */
export function dayMonthIn(at: Date, timeZone: string): string {
  const parts = (tz: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "numeric", day: "numeric" })
      .formatToParts(at)
      .reduce<Record<string, string>>((o, p) => ({ ...o, [p.type]: p.value }), {});
  let p: Record<string, string>;
  try {
    p = parts(timeZone);
  } catch {
    p = parts("UTC");
  }
  return `${Number(p.day)} ${MONTHS[Number(p.month) - 1] ?? ""}`;
}

/** The platforms the offer card shows, in order (LinkedIn when connected: onboarding fix 2). */
const OFFER_PLATFORMS = ["facebook", "instagram", "tiktok", "linkedin"] as const;
/** Offered to add ("+ Add", for the posts made next: these 3 are words only) when not connected. */
const OFFER_ADD = ["instagram", "tiktok"] as const;

export interface OfferPlatform {
  platform: string;
  connected: boolean;
  /** The plan page with this platform to connect after the card; null when connected. */
  href: string | null;
}

/**
 * Pure: the offer's platform tiles: the connected ones (✓) first, then Instagram and TikTok when
 * not connected, each a link to the plan page that connects it after the card.
 */
export function offerPlatforms(connected: readonly string[], from: string): OfferPlatform[] {
  const on = new Set(connected);
  const shown: OfferPlatform[] = OFFER_PLATFORMS.filter((p) => on.has(p)).map((platform) => ({
    platform,
    connected: true,
    href: null,
  }));
  const add: OfferPlatform[] = OFFER_ADD.filter((p) => !on.has(p)).map((platform) => ({
    platform,
    connected: false,
    href: `/connect-more?from=${from}&connect=${platform}`,
  }));
  return [...shown, ...add];
}

/** "Let these 3 go out on their own" (one post: "Let this one go out on its own"). */
export function offerHeadline(count: number): string {
  return count === 1 ? "Let this one go out on its own" : `Let these ${count} go out on their own`;
}
