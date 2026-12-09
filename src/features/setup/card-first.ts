// Card-first onboarding, after the card (board "Card-first onboarding", approved 30 Nov): Free
// month started → Connect → Reading → First real reply → a few answers → You're set up, with
// honeycombs filling one per step. Pure, tested.

/** The honeycomb on top of every setup step after the card: 5 cells. */
export const SETUP_COMBS = 5;

export type CombStage = "started" | "connect" | "reading" | "first" | "answers" | "done";

/** Pure: the cells filled at each stage (the card fills the first). */
export function combsFilled(stage: CombStage): number {
  switch (stage) {
    case "started":
    case "connect":
      return 1;
    case "reading":
      return 2;
    case "first":
      return 3;
    case "answers":
      return 4;
    case "done":
      return 5;
  }
}

/** The fields of a setup reply the first-reply screen reads. */
export interface FirstReplyCandidate {
  itemId: string;
  draftId: string;
  kind: string;
  author: string | null;
  receivedAt: string;
  /** DMs: whole hours left in the reply window; null for comments (and closed DMs). */
  hoursLeft: number | null;
  approved: boolean;
}

/**
 * Pure: the first real reply to show right after the reading: the most recent missed DM Waggle
 * wrote a reply for that can still be answered (inside its reply window), else the most recent
 * comment; null when there's none (the screen is skipped). `more`: the other DMs still waiting.
 */
export function pickFirstReply<T extends FirstReplyCandidate>(
  replies: readonly T[],
): { reply: T; moreDms: number } | null {
  const open = replies.filter((r) => !r.approved);
  const newest = (a: T, b: T) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt);
  const dms = open.filter((r) => r.kind === "dm" && r.hoursLeft !== null).sort(newest);
  const comments = open.filter((r) => r.kind === "comment").sort(newest);
  const reply = dms[0] ?? comments[0];
  if (!reply) return null;
  return { reply, moreDms: dms.filter((r) => r.itemId !== reply.itemId).length };
}

/**
 * Pure: the customer's first name only, from their name or handle ("Maya Cruz" → "Maya",
 * "@maya_bakes" → "Maya"); "A customer" when nothing name-like is left.
 */
export function firstNameOnly(author: string | null | undefined): string {
  const raw = (author ?? "").trim().replace(/^@/, "");
  const word = raw.split(/[\s._\-0-9]+/).find((w) => w.length > 0) ?? "";
  if (word.length < 2 || !/^\p{L}+$/u.test(word)) return "A customer";
  return word[0].toLocaleUpperCase("en-US") + word.slice(1).toLocaleLowerCase("en-US");
}

const HOUR_MS = 3_600_000;

/** Pure: "just now", "2 hours ago", "yesterday", "3 days ago". */
export function askedAgo(receivedAt: string, now: Date): string {
  const ms = now.getTime() - Date.parse(receivedAt);
  if (!Number.isFinite(ms) || ms < HOUR_MS) return "just now";
  const hours = Math.floor(ms / HOUR_MS);
  if (hours < 24) return hours === 1 ? "an hour ago" : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

/** "+ 6 more missed DMs"; null when there are none. */
export function moreDmsLine(n: number): string | null {
  if (n <= 0) return null;
  return `+ ${n} more missed ${n === 1 ? "DM" : "DMs"}`;
}

/**
 * The time-saved estimate: about 3.5 minutes per reply Waggle drafts (reading the message,
 * looking up the answer, typing it: 3 to 4 minutes for a small business owner on a phone).
 */
export const MINUTES_PER_REPLY = 3.5;

/** Pure: minutes saved for `drafted` replies, rounded (to 5 from 10 minutes up). */
export function minutesSaved(drafted: number): number {
  if (drafted <= 0) return 0;
  const m = drafted * MINUTES_PER_REPLY;
  return m < 10 ? Math.round(m) : Math.round(m / 5) * 5;
}

/** Pure: "Waggle has drafted 12 replies · ~40 min saved"; null before any reply. */
export function draftedLine(drafted: number): string | null {
  if (drafted <= 0) return null;
  const m = minutesSaved(drafted);
  const saved = m < 90 ? `~${m} min` : `~${Math.round((m / 60) * 2) / 2} h`;
  return `Waggle has drafted ${drafted} ${drafted === 1 ? "reply" : "replies"} · ${saved} saved`;
}

/**
 * Pure: whether /welcome asks "What's your business called?". Card-first sign-ups don't: the name
 * comes from the connected account (setup's "Looks good / Change"). It is still asked when they
 * chose "Connect later" (setup then has no account to name it from), and for a team organization
 * adding its first brand, as before. Free mode (Staff → Switches) is unchanged: it connects first
 * too, and step 3 asks the name when the account gives none.
 */
export function asksBusinessName(input: {
  hasBrand: boolean;
  /** The organization is the Owner's own (not a team they were added to). */
  personal: boolean;
  /** Started the free month with a card (not on Free). */
  cardFirst: boolean;
  /** Chose "Connect later" on Free month started. */
  connectLater: boolean;
}): boolean {
  if (input.hasBrand) return false;
  if (!input.personal) return true;
  return input.cardFirst && input.connectLater;
}

/**
 * Pure: the bubbles drifting into the honeycomb while Waggle reads: what customers asked about,
 * topics only (never names, handles or their words), e.g. "prices?".
 */
export function bubbleWords(
  topics: readonly { label: string; count: number; muted: boolean }[],
  max = 3,
): string[] {
  return topics
    .filter((t) => !t.muted && t.count > 0)
    .slice(0, max)
    .map((t) => `${t.label.toLocaleLowerCase("en-US")}?`);
}

/** Pure: "23 messages so far" from the reading's counters. */
export function messagesSoFar(found: { messagesFound: number; commentsFound: number }): string {
  const n = found.messagesFound + found.commentsFound;
  return `${n} ${n === 1 ? "message" : "messages"} so far`;
}
