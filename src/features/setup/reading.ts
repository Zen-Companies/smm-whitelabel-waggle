// Step 2's numbers while Waggle reads and once it has read (board "Setup, start to finish",
// approved 23 Nov), and whether the reading still looks alive. Pure, tested; client-safe (the
// catch-up copy module it uses is pure too).

import {
  formatCount,
  readingCounters,
  stillCounting,
} from "@/features/catch-up/first-connect-copy";
import type { CatchUpProgress } from "@/features/catch-up/reveal-data";
import type { PastReadsCount } from "@/features/catch-up/reread-rules";

export interface SetupTile {
  key: string;
  value: string;
  label: string;
  note: string | null;
  /** Red only for a non-zero "no reply" once read. */
  tone: "plain" | "lost";
}

/**
 * While reading: the counters, all plain. "Still waiting" isn't known until the messages are
 * sorted, so it reads "–" and "known when sorted" until then.
 */
export function readingTiles(p: CatchUpProgress): SetupTile[] {
  const tiles: SetupTile[] = readingCounters(p).map((c) =>
    c.key === "waiting" && stillCounting(p.phase, "waiting")
      ? { key: c.key, value: "–", label: "still waiting", note: "known when sorted", tone: "plain" }
      : { ...c, tone: "plain" },
  );
  // Quiet accounts (4 Dec): "1 post you made", once the page's own posts are listed.
  if (typeof p.postsFound === "number") {
    tiles.unshift({
      key: "posts",
      value: formatCount(p.postsFound),
      label: p.postsFound === 1 ? "post you made" : "posts you made",
      note: null,
      tone: "plain",
    });
  }
  return tiles;
}

/**
 * The stat that stands out in honey (owner's feedback, 4 Dec): the page's own posts when they were
 * counted (the quiet path's story), else what's still waiting once it's known. Once a path is
 * suggested (HIG pass, 7 Dec) the honey follows it: DMs → what's waiting, engagement → posts, so
 * the colour points at the same thing as SUGGESTED.
 */
export function statAccent(
  tiles: readonly { key: string; value: string }[],
  suggested?: "dms" | "engagement",
): string | null {
  const waiting = tiles.find((t) => t.key === "waiting" || t.key === "noReply");
  const waitingKey = waiting && waiting.value !== "–" ? waiting.key : null;
  const posts = tiles.some((t) => t.key === "posts") ? "posts" : null;
  if (suggested === "dms") return waitingKey ?? posts;
  if (suggested === "engagement") return posts ?? waitingKey;
  return posts ?? waitingKey;
}

/** Once read: comments, messages and no reply (red only when some got none). */
export function readTiles(input: {
  comments: number;
  messages: number;
  dmAccessMissing: boolean;
  noReply: number;
  capped: boolean;
}): { tiles: SetupTile[]; quiet: boolean } {
  const tiles: SetupTile[] = [
    {
      key: "comments",
      value: formatCount(input.comments),
      label: input.comments === 1 ? "comment" : "comments",
      note: null,
      tone: "plain",
    },
    input.dmAccessMissing
      ? {
          key: "messages",
          value: "—",
          label: "messages",
          note: "Waggle can’t see them yet",
          tone: "plain",
        }
      : {
          key: "messages",
          value: formatCount(input.messages),
          label: input.messages === 1 ? "message" : "messages",
          note: null,
          tone: "plain",
        },
    {
      key: "noReply",
      value: formatCount(input.noReply, { capped: input.capped, sorted: true }),
      label: "no reply",
      note: null,
      tone: input.noReply > 0 ? "lost" : "plain",
    },
  ];
  return { tiles, quiet: input.comments + input.messages + input.noReply === 0 };
}

/** No change in this long: the reading looks stuck, so the page says so (no endless spin). */
export const READING_STALL_MS = 5 * 60 * 1000;
/** Asks that failed in a row before the page says it can't check. */
export const READING_FAIL_LIMIT = 5;

export type ReadingHealth = "ok" | "stalled" | "offline";

/** Whether the reading still looks alive, from the polling so far. */
export function readingHealth(input: {
  failures: number;
  lastChangeAt: number;
  now: number;
}): ReadingHealth {
  if (input.failures >= READING_FAIL_LIMIT) return "offline";
  if (input.now - input.lastChangeAt >= READING_STALL_MS) return "stalled";
  return "ok";
}

/**
 * Onboarding P3 (owner, 11 Dec): the numbers "Here's what Waggle found" shows. The screen switches
 * the moment the live check (the 2-second poll) says the read is done, and that check carries the
 * final numbers; the page's own copy may still be from before (its reload lands a moment later).
 * So: the live check once it says done, until the page's copy is done too (then the page's, which
 * is as new or newer). A different read (read again) always takes the page's.
 */
export function resultsProgress(
  live: CatchUpProgress | null | undefined,
  page: CatchUpProgress | null,
): CatchUpProgress | null {
  if (!live) return page;
  if (!page) return live;
  if (live.catchUpId !== page.catchUpId) return page;
  return live.phase === "ready" && page.phase !== "ready" ? live : page;
}

/** "Writing replies · 2 of 5": the replies asked for and how many are written (or handed over). */
export function writingLine(w: { done: number; of: number }): string {
  return `Writing replies · ${Math.min(w.done, w.of)} of ${w.of}`;
}

/**
 * How long after a readable account's connect setup waits for its catch-up row before deciding
 * nothing will be read (the webhook upserts the account, then starts the catch-up).
 */
export const STARTING_READ_MS = 2 * 60 * 1000;

/**
 * "read": the brand has a catch-up. "before": the same real account was read before, elsewhere
 * (one read per account, ever). "starting": connected moments ago, its catch-up is on its way.
 * "none": nothing to read (or the read never started).
 */
export type ReadState = "read" | "before" | "starting" | "none";

/** Pure: where step 2's reading stands for the brand's readable account. */
export function readStateOf(input: {
  hasCatchUp: boolean;
  /**
   * The brand's readable account, if any: how its earlier reads elsewhere count (pastReadsCount),
   * and when it connected.
   */
  account: { pastReads: PastReadsCount; connectedAt: string } | null;
  now: Date;
}): ReadState {
  if (input.hasCatchUp) return "read";
  const a = input.account;
  if (!a) return "none";
  if (a.pastReads === "counted") return "before";
  // A first read, or one that reads again on its own (the earlier read gave up or its business
  // is gone): its catch-up is on its way, so setup shows the reading screen, not "already read".
  if (input.now.getTime() - Date.parse(a.connectedAt) < STARTING_READ_MS) return "starting";
  // Its own read never started: "already read" with the button that starts it now (kind auto).
  return a.pastReads === "rereads" ? "before" : "none";
}

/** Onboarding fix 6: the "already read" screen's where, and the read-again choice. */
export interface ReadAgain {
  /** "@sunnysidebakes was read in FREEDOM10 on 24 Nov." */
  line: string;
  /**
   * allowed: "Read the last 30 days again". wait: "You can read it again on <until>". auto: the
   * earlier read gave up or its business is gone (it reads again on its own at the next connect;
   * the button starts it now).
   */
  kind: "allowed" | "wait" | "auto";
  /** "3 Jan" for wait. */
  until: string | null;
}
