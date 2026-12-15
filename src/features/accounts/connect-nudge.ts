// connect_nudge (board "Connect friction", approved 15 Dec): a new owner who left without
// connecting gets one nudge through HighLevel (Walter's workflow sends the email and SMS). Pure.

export type NudgeReason = "never_tried" | "abandoned" | "failed";

/** How long after sign-up before anyone is nudged (owner's pick, 15 Dec). */
export const NUDGE_AFTER_MS = 60 * 60_000;
/** Only sign-ups this recent are looked at, so a deploy never nudges everyone at once. */
export const NUDGE_LOOKBACK_MS = 48 * 60 * 60_000;

/**
 * Pure: why to nudge this owner now, "wait" when it's too early (the first hour, or a try still
 * open), or null when there's nothing to nudge (they connected).
 */
export function nudgeReason(input: {
  signedUpAt: Date;
  now: Date;
  latestTry: { outcome: string | null; startedAt: Date } | null;
  everConnected: boolean;
}): NudgeReason | "wait" | null {
  if (input.everConnected) return null;
  if (input.now.getTime() - input.signedUpAt.getTime() < NUDGE_AFTER_MS) return "wait";
  const t = input.latestTry;
  if (!t) return "never_tried";
  if (t.outcome === "connected") return null;
  if (t.outcome === "failed") return "failed";
  if (t.outcome === "abandoned" || t.outcome === "returned_without_account") return "abandoned";
  return "wait";
}

/**
 * Pure (review fix, 15 Dec): someone who came to join a team, not a new owner. With no business of
 * their own, an accepted invite or one still open (signed up from the link, not accepted yet)
 * means the nudge to connect "their" account is not for them.
 */
export function joinsATeam(input: {
  ownsBusiness: boolean;
  acceptedInvites: number;
  pendingInvites: number;
}): boolean {
  return !input.ownsBusiness && (input.acceptedInvites > 0 || input.pendingInvites > 0);
}
