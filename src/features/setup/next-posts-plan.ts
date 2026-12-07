// Quiet accounts, part 3: when the 3 saved posts go out. Step 5 plans them at the account's best
// hours (Zernio's best time to post, synced by analytics) or plain weekday mornings, spaced by how
// often they post (the read's posting history since 5 Dec; an old "How often" answer otherwise); on payment a time that has passed moves to the next good slot.
// Pure, tested (server: it reads the time zone helpers from publishing).

import { fromWallClock, wallClockIn } from "@/features/publishing";
import { weekdayOf, NEXT_POSTS, type PlanTime } from "./next-posts";

/** A good time to post in the owner's week (0 = Monday), on their clock. */
export interface GoodSlot {
  dayOfWeek: number;
  hour: number;
  minute: number;
}

/** Plain defaults (weekday mornings) when the page has no best times yet: Mon–Fri, 8 AM. */
export const DEFAULT_SLOTS: readonly GoodSlot[] = [0, 1, 2, 3, 4].map((d) => ({
  dayOfWeek: d,
  hour: 8,
  minute: 0,
}));

/**
 * How many days the 3 posts are spread over, from "How often do you post now?": rarely (or not
 * answered) about 2 weeks, weekly about 10 days, most days about a week.
 */
export function spanDays(often: string | null | undefined): number {
  if (often === "most_days") return 7;
  if (often === "weekly") return 10;
  return 14;
}

/**
 * Pure: how often they post, from the read's posting history (combined onboarding, 5 Dec: the
 * questions are gone, decision 4). 20+ posts in 30 days is most days, 4+ about weekly, fewer is
 * rarely. Null when the read didn't count their posts (then a saved answer, else rarely).
 */
export function oftenFromPosts(postsFound: number | null | undefined): string | null {
  if (postsFound === null || postsFound === undefined) return null;
  if (postsFound >= 20) return "most_days";
  if (postsFound >= 4) return "weekly";
  return "rarely";
}

/** "2026-12-08" plus n days. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const pad = (n: number) => String(n).padStart(2, "0");
const timeOf = (s: GoodSlot) => `${pad(s.hour)}:${pad(s.minute)}`;

/**
 * Pure: the 3 posts' days and times. The first from tomorrow, the next ones about half the span
 * apart (rarely: tomorrow, +7, +14 days; weekly: +5, +10; most days: +3, +6); each on the first
 * day from its mark that has a good slot (the slots in order of preference), never two on one day.
 */
export function planTimes(input: {
  /** Today on the owner's clock, "YYYY-MM-DD". */
  today: string;
  often: string | null | undefined;
  slots: readonly GoodSlot[];
}): PlanTime[] {
  const slots = input.slots.length ? input.slots : DEFAULT_SLOTS;
  const gap = Math.floor(spanDays(input.often) / 2);
  const out: PlanTime[] = [];
  let earliest = addDays(input.today, 1);
  for (let i = 0; i < NEXT_POSTS; i++) {
    const mark = addDays(input.today, 1 + i * gap);
    let day = mark > earliest ? mark : earliest;
    for (let tries = 0; tries < 7; tries++) {
      const slot = slots.find((s) => s.dayOfWeek === weekdayOf(day));
      if (slot) {
        out.push({ day, time: timeOf(slot) });
        break;
      }
      day = addDays(day, 1);
    }
    earliest = addDays(out.at(-1)?.day ?? day, 1);
  }
  return out;
}

/** Scheduled posts go at least this far ahead (above the posting layer's 5 minutes). */
export const SCHEDULE_AHEAD_MS = 60 * 60_000;

/**
 * Pure: on payment, the saved posts' times, a time that has passed (or is within the hour) moved
 * to the next good slot: the same time of day, on the next day from today that is one of the good
 * days (the days the posts were planned on), never on or before the post before it. The order and
 * the times of day are kept.
 */
export function moveForward(input: {
  times: readonly PlanTime[];
  now: Date;
  timeZone: string;
  /** The weekdays (0 = Monday) the posts may go on; empty: any day. */
  goodDays: readonly number[];
}): (PlanTime & { at: Date; moved: boolean })[] {
  const lower = input.now.getTime() + SCHEDULE_AHEAD_MS;
  const today = wallClockIn(input.now, input.timeZone).day;
  const good = (day: string) => !input.goodDays.length || input.goodDays.includes(weekdayOf(day));
  const out: (PlanTime & { at: Date; moved: boolean })[] = [];
  for (const t of input.times) {
    const prev = out.at(-1)?.day ?? null;
    const at = fromWallClock(t.day, t.time, input.timeZone);
    if (at.getTime() >= lower && (!prev || t.day > prev)) {
      out.push({ ...t, at, moved: false });
      continue;
    }
    const from = prev && addDays(prev, 1) > today ? addDays(prev, 1) : today;
    let picked: (PlanTime & { at: Date; moved: boolean }) | null = null;
    for (let n = 0; n < 15 && !picked; n++) {
      const day = addDays(from, n);
      if (!good(day)) continue;
      const when = fromWallClock(day, t.time, input.timeZone);
      if (when.getTime() >= lower) picked = { day, time: t.time, at: when, moved: true };
    }
    // Every weekday comes round within 15 days; the fallback is the next day after the lower mark.
    out.push(
      picked ?? {
        day: addDays(from, 1),
        time: t.time,
        at: fromWallClock(addDays(from, 1), t.time, input.timeZone),
        moved: true,
      },
    );
  }
  return out;
}
