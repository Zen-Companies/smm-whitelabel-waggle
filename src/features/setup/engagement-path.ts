// Combined onboarding, part 3 (approved 5 Dec, board RCombinedFlow2): lane 3 "Get more
// engagement". The words on Walter's Q1 "What Waggle found", Q1a "Pick up where you left off",
// Q4's "Next fix: your DMs" row, B1 "1 message has waited 3 days", B3 "2 fixes done today", Q7A
// and Q7b the Free home. Every number comes from the read or the Inbox; nothing is made up
// (rule 8). Pure, tested; client-safe.

import { platformLabel } from "@/lib/social/platforms";

const DAY_MS = 24 * 60 * 60 * 1000;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Fewer posts than this in 30 days (about weekly): "Only N posts in 30 days" is a finding. */
export const FEW_POSTS = 4;

/** The longest quote shown from a waiting message (the owner's own customer, shown, never logged). */
export const QUOTE_MAX = 80;

/** What's waiting in the Inbox, as lane 3 says it. */
export interface WaitingFinding {
  count: number;
  /** Whole days the oldest has waited (0: since today). */
  days: number;
  /** The oldest one's words, cut to QUOTE_MAX; null when it had none (a photo, a sticker). */
  quote: string | null;
  /** Waggle's reply is written for at least one of them. */
  replyReady: boolean;
}

/**
 * Pure: the waiting finding from the answer queue (DMs past their 24 hours are already left out:
 * they can't be answered). Null when nothing is waiting: the finding and its link are dropped.
 */
export function waitingFinding(
  items: readonly { receivedAt: string; text: string; hasDraft: boolean }[],
  now: Date,
): WaitingFinding | null {
  if (!items.length) return null;
  const oldest = [...items].sort((a, b) => (a.receivedAt < b.receivedAt ? -1 : 1))[0]!;
  const days = Math.max(0, Math.floor((now.getTime() - Date.parse(oldest.receivedAt)) / DAY_MS));
  const words = oldest.text.replace(/\s+/g, " ").trim();
  const quote = !words
    ? null
    : words.length > QUOTE_MAX
      ? `${words.slice(0, QUOTE_MAX - 1).trimEnd()}…`
      : words;
  return { count: items.length, days, quote, replyReady: items.some((i) => i.hasDraft) };
}

/** "3 days", "1 day", "since today". */
export function waitedWords(days: number): string {
  return days < 1 ? "since today" : plural(days, "day", "days");
}

/** The message row's second line: "3 days ago", "1 day ago", "today". */
export function agoWords(days: number): string {
  return days < 1 ? "today" : `${plural(days, "day", "days")} ago`;
}

/** The message row's title: "1 message waiting", "3 messages waiting". */
export function waitingCount(count: number): string {
  return `${plural(count, "message", "messages")} waiting`;
}

/** Q1's finding, Q1a/Q7A/Q7b's row: "1 message waiting 3 days", "4 messages waiting, the oldest 3 days". */
export function waitingTitle(w: Pick<WaitingFinding, "count" | "days">): string {
  if (w.count === 1) return `1 message waiting ${waitedWords(w.days)}`;
  return w.days < 1
    ? `${w.count} messages waiting since today`
    : `${w.count} messages waiting, the oldest ${waitedWords(w.days)}`;
}

/** B1's title: "1 message has waited 3 days" (Walter's words). */
export function waitedTitle(w: Pick<WaitingFinding, "count" | "days">): string {
  if (w.days < 1) return w.count === 1 ? "1 message is waiting" : `${w.count} messages are waiting`;
  return w.count === 1
    ? `1 message has waited ${waitedWords(w.days)}`
    : `${w.count} messages have waited up to ${waitedWords(w.days)}`;
}

/** Q4's row under "Next fix: your DMs": "1 message waiting 3 days · reply ready". */
export function dmRowLine(w: WaitingFinding): string {
  return `${waitingTitle(w)} · ${w.replyReady ? "reply ready" : "Waggle is writing the reply"}`;
}

/** Q1's "Get on top of my DMs · 1 waiting →" (M5, owner, 11 Dec: the choice's own words). */
export function startWithLabel(count: number): string {
  return `Get on top of my DMs · ${count} waiting →`;
}

/** B1's send button: "Send 1 reply" (the DMs path's own label for more). */
export const SEND_ONE = "Send 1 reply";

/** The places a post could also go, for "Only on <Platform>": the big four, in this order. */
const EVERYWHERE = ["facebook", "instagram", "tiktok", "googlebusiness"] as const;

/** "Instagram, TikTok and Google" (the ones not connected), Walter's short names. */
export function othersWords(connected: readonly string[]): string {
  const short = (p: string) => (p === "googlebusiness" ? "Google" : platformLabel(p));
  const names = EVERYWHERE.filter((p) => !connected.includes(p)).map(short);
  if (names.length <= 1) return names[0] ?? "other places";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export interface Finding {
  key: "posts" | "only" | "waiting";
  /** Red for the posting problems, honey for what's waiting. */
  tone: "red" | "honey";
  title: string;
  line: string;
}

/**
 * Pure: Q1's findings, only those that are true. Few posts (known and under about weekly); one
 * place only (a single connected account); messages waiting (with the oldest's words, which the
 * owner may see: their own customer's message).
 */
export function findings(input: {
  postsFound: number | null;
  connected: readonly string[];
  waiting: WaitingFinding | null;
}): Finding[] {
  const out: Finding[] = [];
  const n = input.postsFound;
  if (n !== null && n < FEW_POSTS) {
    out.push({
      key: "posts",
      tone: "red",
      title: n === 0 ? "No posts in 30 days" : `Only ${plural(n, "post", "posts")} in 30 days`,
      line: "Pages that go quiet get shown to fewer people, so fewer likes and messages.",
    });
  }
  const places = [...new Set(input.connected)];
  if (places.length === 1) {
    out.push({
      key: "only",
      tone: "red",
      title: `Only on ${platformLabel(places[0]!)}`,
      line: `People on ${othersWords(places)} never see your posts.`,
    });
  }
  if (input.waiting) {
    const w = input.waiting;
    out.push({
      key: "waiting",
      tone: "honey",
      title: waitingTitle(w),
      line: w.quote
        ? `“${w.quote}” is still unanswered.`
        : w.count === 1
          ? "It’s still unanswered."
          : "They’re still unanswered.",
    });
  }
  return out;
}

/** Q1a's line: "You posted 2 times in the last 30 days." (null: not known). */
export function postedLast30(postsFound: number | null): string | null {
  if (postsFound === null) return null;
  if (postsFound === 0) return "You didn’t post in the last 30 days.";
  return `You posted ${plural(postsFound, "time", "times")} in the last 30 days.`;
}

/** Q7b's free-month line: "Your 2 saved posts can go out on their own, on every account". */
export function freeMonthHero(saved: number): string {
  if (saved <= 0) return "Your posts can go out on their own, on every account";
  return saved === 1
    ? "Your saved post can go out on its own, on every account"
    : `Your ${saved} saved posts can go out on their own, on every account`;
}

/** Q7b's "1 posted · 2 saved" (posted counts the first post and the saved ones that went). */
export function postedSavedLine(posted: number, saved: number): string {
  return `${posted} posted · ${saved} saved`;
}

/** Q7A's sticky button: "Post “Behind the scenes” now". */
export function postTitleNow(title: string): string {
  return `Post “${title}” now`;
}

/** The step bar's labels on lane 3 (Q1 → Q5). */
export const LANE3_SECOND = "What you found";
export const LANE3_THIRD = "First post";
