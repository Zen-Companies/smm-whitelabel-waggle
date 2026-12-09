// Onboarding fix 6 (board "Fix 6 · Read the last 30 days again", approved 4 Dec; the owner chose
// "give users the option", no staff button): a real account is read once, but its owner may read
// its last 30 days again, once every 30 days. It reads again on its own, with no button, when the
// earlier read gave up or its business was deleted or offboarded. Pure, tested; client-safe.

import { CATCH_UP_MAX_ATTEMPTS } from "./rules";

/** One re-read per real account in this many days. */
export const REREAD_EVERY_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** An earlier read of the same real account (a catch_ups row), as the rule needs it. */
export interface PastRead {
  id: string;
  createdAt: string;
  /** This read was itself a read again. */
  reread: boolean;
  stage: string;
  attempts: number;
  /** Its business was deleted, offboarded or purged, or its organization closed. */
  businessGone: boolean;
}

export type ReReadDecision =
  /** Reads again on its own (the earlier read gave up, or its business is gone). */
  | { kind: "auto"; latestId: string }
  /** The owner may tap "Read the last 30 days again". */
  | { kind: "allowed"; latestId: string }
  /** Used: "You can read it again on <date>". */
  | { kind: "wait"; latestId: string; until: string }
  /** Never read: an ordinary first read. */
  | { kind: "first" };

/** Pure: the read gave up (it stopped after its last attempt). */
export const gaveUp = (r: Pick<PastRead, "stage" | "attempts">): boolean =>
  r.stage === "done" && r.attempts >= CATCH_UP_MAX_ATTEMPTS;

/**
 * Pure: may this real account be read again now? The latest read decides "auto" (it gave up, or
 * its business is gone). Otherwise once every 30 days, counted from the last read again (the first
 * read doesn't count: the board's "read in FREEDOM10 on 24 Nov" still offers the button on 4 Dec).
 */
export function rereadDecision(reads: readonly PastRead[], now: Date): ReReadDecision {
  if (!reads.length) return { kind: "first" };
  const sorted = [...reads].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latest = sorted[0];
  if (gaveUp(latest) || latest.businessGone) return { kind: "auto", latestId: latest.id };
  const lastAgain = sorted.find((r) => r.reread);
  if (lastAgain) {
    const until = Date.parse(lastAgain.createdAt) + REREAD_EVERY_DAYS * DAY_MS;
    if (now.getTime() < until) {
      return { kind: "wait", latestId: latest.id, until: new Date(until).toISOString() };
    }
  }
  return { kind: "allowed", latestId: latest.id };
}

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

/** "24 Nov" (UTC). */
export function shortDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/**
 * Pure: where the latest read happened, as the screen says it. Its business by name only when it
 * is in the viewer's own organization ("in FREEDOM10"); "here" for this business; otherwise "in
 * another Waggle account" (never another organization's name).
 */
export function readWhere(
  read: { tenantId: string; organizationId: string | null; businessName: string },
  viewer: { tenantId: string; organizationId: string },
): string {
  if (read.tenantId === viewer.tenantId) return "here";
  if (read.organizationId && read.organizationId === viewer.organizationId) {
    return `in ${read.businessName}`;
  }
  return "in another Waggle account";
}

/** "@sunnysidebakes was read in FREEDOM10 on 24 Nov." ("read again here on 4 Dec" after one). */
export function readWhereLine(input: {
  who: string;
  where: string;
  at: string;
  reread: boolean;
}): string {
  return `${input.who} was read${input.reread ? " again" : ""} ${input.where} on ${shortDate(input.at)}.`;
}
