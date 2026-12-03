// Funnel drop-off alerts (4 Dec): which queued alerts go out this run. Pure, no I/O, no clock reads.
// Flood guard: at most FLOOD_LIMIT_PER_HOUR alerts sent in any rolling hour. Past that, the rest
// are folded into one roll-up message, at most once an hour; with a roll-up already out this hour
// they wait in the queue for the window to free up.

export const FLOOD_LIMIT_PER_HOUR = 10;
export const FLOOD_WINDOW_MS = 60 * 60_000;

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
