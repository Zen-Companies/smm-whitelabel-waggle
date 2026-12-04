// Combined onboarding, part 1 (approved 5 Dec): after the read the owner picks where to start,
// "Get on top of my DMs" or "Get more engagement" (Walter's Scan and ScanQuiet). The data marks
// one SUGGESTED (5 or more waiting: the DMs; fewer: engagement); the owner may pick either. DMs
// picked with fewer than 5 waiting opens 5a "Nothing to catch up on". Pure, tested; client-safe.

import { z } from "zod";

export const START_PATHS = ["dms", "engagement"] as const;
export type StartPath = (typeof START_PATHS)[number];
export const startPathSchema = z.enum(START_PATHS);
export const isStartPath = (v: unknown): v is StartPath =>
  typeof v === "string" && (START_PATHS as readonly string[]).includes(v);

/** 5 or more waiting (comments and DMs with no reply): the DMs are SUGGESTED (owner, 5 Dec). */
export const WAITING_LINE = 5;

/**
 * Pure: the SUGGESTED choice. Messages kept private and carried on with comments only (fix 4):
 * engagement, since the inbox wasn't read (board 1/2, "4b").
 */
export function suggestedStart(input: { waiting: number; commentsOnly: boolean }): StartPath {
  if (input.commentsOnly) return "engagement";
  return input.waiting >= WAITING_LINE ? "dms" : "engagement";
}

/** Pure: where "Get on top of my DMs" lands: What you missed, or 5a when little is waiting. */
export function dmsLanding(waiting: number): "missed" | "nothing" {
  return waiting >= WAITING_LINE ? "missed" : "nothing";
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Fewer posts than this in 30 days reads "Only N posts" (about weekly is 4). */
const FEW_POSTS = 4;

export interface ChoiceLine {
  stat: string;
  tone: "plain" | "danger" | "honey" | "success";
  body: string;
}

export interface ChoiceCopy {
  /** Top first; the first one is SUGGESTED. */
  order: [StartPath, StartPath];
  sub: string;
  dms: ChoiceLine;
  engagement: ChoiceLine;
}

/**
 * Pure: the result card's words (Walter's Scan and ScanQuiet), with real numbers. Rule 8: only
 * what the read found; "0 waiting · all N answered" only when nothing waits.
 */
export function choiceCopy(input: {
  platform: string;
  waiting: number;
  /** Comments and DMs found in the 30 days. */
  messages: number;
  postsFound: number | null;
  commentsOnly: boolean;
}): ChoiceCopy {
  const suggested = suggestedStart(input);
  const order: [StartPath, StartPath] =
    suggested === "dms" ? ["dms", "engagement"] : ["engagement", "dms"];
  const quiet = suggested === "engagement";
  const sub = input.commentsOnly
    ? `Your last 30 days on ${input.platform}. Waggle read your comments only.`
    : quiet
      ? `Your last 30 days on ${input.platform}. Your page has gone quiet, so start with engagement.`
      : `Your last 30 days on ${input.platform}. What do you want to fix first?`;

  let dms: ChoiceLine;
  if (input.commentsOnly) {
    dms = {
      stat: `${plural(input.waiting, "comment", "comments")} waiting for a reply`,
      tone: "plain",
      body: "Answer them now. From here on, every new comment lands in one inbox with a reply ready.",
    };
  } else if (!quiet) {
    dms = {
      stat: `${plural(input.waiting, "message", "messages")} still waiting for a reply`,
      tone: "plain",
      body: "Answer them now. From here on, every new DM lands in one inbox with a reply ready, so none slip through.",
    };
  } else if (input.waiting === 0) {
    dms = {
      stat:
        input.messages === 0
          ? "No messages in 30 days"
          : `0 waiting · all ${plural(input.messages, "message", "messages")} answered`,
      tone: input.messages === 0 ? "plain" : "success",
      body: "Nothing to catch up on yet. Waggle will catch every new DM from here on.",
    };
  } else {
    dms = {
      stat: `${input.waiting} waiting · ${plural(input.messages, "message", "messages")} in 30 days`,
      tone: "plain",
      body: "Not much to catch up on yet. Waggle will catch every new DM from here on.",
    };
  }

  const posts = input.postsFound;
  const stat =
    posts === null
      ? "More posts, more people finding you"
      : posts === 0
        ? "No posts in 30 days"
        : posts < FEW_POSTS
          ? `Only ${plural(posts, "post", "posts")} in 30 days`
          : `${plural(posts, "post", "posts")} in 30 days`;
  const fewPosts = posts !== null && posts < FEW_POSTS;
  const engagement: ChoiceLine = {
    stat,
    // Walter: red on the busy card, dark honey when engagement is SUGGESTED.
    tone: !fewPosts ? "plain" : quiet ? "honey" : "danger",
    body: quiet
      ? "Start here. Write one post and Waggle shares it to all your socials at once. More posts bring more likes, comments and messages."
      : "Write one post and Waggle shares it to all your socials at once. More likes, more comments, more people finding you.",
  };
  return { order, sub, dms, engagement };
}

/** Pure: 5a "Nothing to catch up on" with the read's numbers. */
export function nothingCopy(input: { messages: number; waiting: number; postsFound: number | null }): {
  big: string;
  stat: string;
  note: string | null;
  tone: "success" | "plain";
  why: string;
} {
  const word = input.messages === 1 ? "message" : "messages";
  const rule = "When a page posts less, fewer people see it, so fewer people message.";
  const posted =
    input.postsFound === null
      ? null
      : input.postsFound === 0
        ? "You didn’t post in the last 30 days."
        : `You posted ${plural(input.postsFound, "time", "times")} in 30 days.`;
  const why = posted ? `${posted} ${rule}` : rule;
  if (input.waiting > 0) {
    return {
      big: String(input.messages),
      stat: `${word} in 30 days, ${input.waiting} still waiting`,
      note: input.waiting === 1 ? "Answer it from your home." : "Answer them from your home.",
      tone: "plain",
      why,
    };
  }
  if (input.messages === 0) {
    return { big: "0", stat: "messages in 30 days", note: null, tone: "plain", why };
  }
  return {
    big: String(input.messages),
    stat: `${word} in 30 days, all answered`,
    note: "Nice. Nothing slipped through.",
    tone: "success",
    why,
  };
}

/** Walter's rotating lines under the loader, in order; they loop while Waggle reads. */
export const SCAN_LINES = [
  "Reading your messages",
  "Reading your comments",
  "Reading your own posts",
] as const;
/** How long each line shows. */
export const SCAN_LINE_MS = 1400;

export function scanLine(i: number): string {
  return SCAN_LINES[((i % SCAN_LINES.length) + SCAN_LINES.length) % SCAN_LINES.length];
}
