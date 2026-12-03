// Funnel drop-off alerts (4 Dec): which queued alerts go out this run. Pure, no I/O, no clock reads.
// Flood guard: at most FLOOD_LIMIT_PER_HOUR alerts sent in any rolling hour. Past that, the rest
// are folded into one roll-up message, at most once an hour; with a roll-up already out this hour
// they wait in the queue for the window to free up.

import { ROAM_POST_TIMEOUT_MS } from "@/lib/roam";

export const FLOOD_LIMIT_PER_HOUR = 10;
export const FLOOD_WINDOW_MS = 60 * 60_000;
/** A row whose post failed this many times stops being retried (status 'failed'). */
export const MAX_POST_ATTEMPTS = 5;
/** Margin kept after a Roam post's own timeout, so a slow post still ends inside the run. */
export const POST_MARGIN_MS = 5_000;
/** Any Roam post (alert, roll-up, summary) starts only with this much of the minute job left: 13 s. */
export const POST_MIN_REMAINING_MS = ROAM_POST_TIMEOUT_MS + POST_MARGIN_MS;

export interface DeliveryPlan<T> {
  /** Posted one by one, oldest first. */
  post: T[];
  /** Covered by one roll-up message instead (empty: no roll-up this run). */
  rollUp: T[];
}

export function planDelivery<T>(input: {
  /** Queued rows, oldest first. */
  queued: readonly T[];
  /** Alerts sent in the last FLOOD_WINDOW_MS. */
  sentInLastHour: number;
  /** When the last roll-up went out, or null. */
  rollupAt: Date | null;
  now: Date;
}): DeliveryPlan<T> {
  const room = Math.max(0, FLOOD_LIMIT_PER_HOUR - input.sentInLastHour);
  const post = input.queued.slice(0, room);
  const left = input.queued.slice(room);
  const rollupThisHour =
    input.rollupAt !== null && input.now.getTime() - input.rollupAt.getTime() < FLOOD_WINDOW_MS;
  return { post, rollUp: left.length > 0 && !rollupThisHour ? left : [] };
}

/**
 * The roll-up goes out whenever rows are left for it, even if some posts failed this run; only a
 * run that stopped early (out of time) skips it, since its planned posts never got their turn.
 */
export function shouldRollUp(input: { rollUpCount: number; stoppedEarly: boolean }): boolean {
  return input.rollUpCount > 0 && !input.stoppedEarly;
}

/** One key per clock hour: a retried roll-up in the same hour reuses it. */
export function rollupKey(now: Date): string {
  return `funnel-rollup:${now.toISOString().slice(0, 13)}`;
}

/** A failed post: one more attempt counted, and after MAX_POST_ATTEMPTS the row stops retrying. */
export function afterFailedPost(attempts: number): { attempts: number; status: "queued" | "failed" } {
  const next = attempts + 1;
  return { attempts: next, status: next >= MAX_POST_ATTEMPTS ? "failed" : "queued" };
}
