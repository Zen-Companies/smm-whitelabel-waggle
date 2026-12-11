import { editorFor } from "./answer-editor";

// Combined onboarding, part 2 (approved 5 Dec, board RCombinedFlow1): lane 2 "Get on top of my
// DMs", Walter's screens 5 → 11. Pure: the words and numbers each screen shows, from real data.

/** Where "Answer these N now" opens: Walter's 6, Answer them. */
export const ANSWER_HREF = "/setup/answer";
/** Where a next account's Connect comes back to: Walter's 10, the waggle dance, then Today. */
export const CONNECTED_PATH = "/setup/connected";
/**
 * Onboarding P9 (owner, 11 Dec): the DMs plan page's ← Back goes where the owner came from.
 * "Skip, add another account" on What you missed (S21) says ?back=setup; everything else (N
 * replies sent, S29) came from the answer screen, which shows the replies as sent (the Back
 * rule's exception 3: never the send screen as unsent).
 */
export function dmsPlanBack(back: unknown): "/setup" | "/setup/answer" {
  return back === "setup" ? "/setup" : "/setup/answer";
}
/** The ?back= the DMs plan page keeps through its own links (Talk to us, a cancelled card). */
export const dmsPlanBackParam = (back: unknown): string => (back === "setup" ? "&back=setup" : "");
/** The plan page's ?from= for Walter's 8, worded for adding accounts. */
export const DMS_PLAN_FROM = "dms";

/** Meta's 24-hour rule only applies to its own platforms (the link says "Meta's 24-hour rule"). */
export function metaRule(platform: string): boolean {
  return platform === "facebook" || platform === "instagram";
}

/** Screen 5's numbers: what's locked, what can still be answered, and the button's total. */
export function missedNumbers(input: {
  locked: number;
  /** DMs still inside the 24-hour window. */
  dms: number;
  comments: number;
}): { locked: number; dms: number; comments: number; answerable: number } {
  const n = (v: number) => Math.max(0, Math.floor(v));
  const dms = n(input.dms);
  const comments = n(input.comments);
  return { locked: n(input.locked), dms, comments, answerable: dms + comments };
}

/** "Answer these 15 now" / "Answer this one now". */
export function answerNowLabel(n: number): string {
  return n === 1 ? "Answer this one now" : `Answer these ${n} now`;
}

/** Screen 6's send button: "Pick at least one", "Send 1 reply", "Send 3 replies". */
export function sendLabel(n: number): string {
  if (n <= 0) return "Pick at least one";
  return n === 1 ? "Send 1 reply" : `Send ${n} replies`;
}

/** Screen 6: ticked to start are the items with Waggle's reply ready (never one that needs a fact). */
export function defaultTicked(items: readonly { itemId: string; hasDraft: boolean }[]): string[] {
  return items.filter((i) => i.hasDraft).map((i) => i.itemId);
}

/** "Message · 3 h ago" / "Comment · 2 days ago". */
export function kindAgo(kind: "dm" | "comment", receivedAt: string, now: Date): string {
  const mins = Math.max(0, Math.round((now.getTime() - new Date(receivedAt).getTime()) / 60_000));
  const ago =
    mins < 60
      ? `${Math.max(1, mins)} min ago`
      : mins < 48 * 60
        ? `${Math.round(mins / 60)} h ago`
        : `${Math.round(mins / 1440)} days ago`;
  return `${kind === "dm" ? "Message" : "Comment"} · ${ago}`;
}

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/**
 * Worker Bee's one-fact ask on a reply Waggle couldn't write (decision 7): one line, from the
 * customer's words only (no AI, never a guess), and which business fact the answer is saved as.
 */
export function factAsk(text: string): {
  field: "hours" | "address" | "contact" | "price" | "answer";
  ask: string;
  placeholder: string;
} {
  const editor = editorFor(text);
  if (editor === "hours") {
    const day = DAYS.find((d) => new RegExp(`\\b${d}`, "i").test(text));
    return {
      field: "hours",
      ask: day ? `What are your ${day} hours?` : "What are your opening hours?",
      placeholder: "e.g. Mon to Fri 9am to 5pm, Sat 10am to 2pm",
    };
  }
  if (editor === "price") {
    return {
      field: "price",
      ask: "What do you charge for this?",
      placeholder: "What it is and what it costs",
    };
  }
  if (editor === "address") {
    return {
      field: "address",
      ask: "Where can customers find you?",
      placeholder: "Your address or area",
    };
  }
  if (editor === "contact") {
    return {
      field: "contact",
      ask: "How can customers reach you?",
      placeholder: "A phone number or email",
    };
  }
  return {
    field: "answer",
    ask: "What should Waggle tell them?",
    placeholder: "Tell Waggle like you'd tell a new staff member",
  };
}

/** Screen 7's title and the line under it. */
export function doneCopy(sent: number, left: number): { title: string; more: string | null } {
  return {
    title: sent === 0 ? "Nothing sent yet" : sent === 1 ? "1 reply sent" : `${sent} replies sent`,
    more: left > 0 ? `${left} more ${left === 1 ? "is" : "are"} still waiting.` : null,
  };
}

/** Screen 7's checklist line: "2 missed messages answered". */
export function answeredLine(sent: number): string {
  return sent === 1 ? "1 missed message answered" : `${sent} missed messages answered`;
}

/** "Only 2 posts in 30 days" (few), "9 posts in 30 days", or null when the count isn't known. */
export function postsLine(postsFound: number | null | undefined): string | null {
  if (postsFound === null || postsFound === undefined) return null;
  const n = Math.max(0, Math.floor(postsFound));
  const posts = `${n} post${n === 1 ? "" : "s"} in 30 days`;
  return n < 8 ? `Only ${posts}` : posts;
}

/**
 * Screen 7's teach row's second line, from what the waiting messages ask: "3 people asked about
 * price · 1 about hours". Null when none ask about either.
 */
export function teachLine(texts: readonly string[]): string | null {
  let price = 0;
  let hours = 0;
  for (const t of texts) {
    const e = editorFor(t);
    if (e === "price") price += 1;
    else if (e === "hours") hours += 1;
  }
  const who = (n: number) => `${n} ${n === 1 ? "person" : "people"} asked`;
  if (price && hours) return `${who(price)} about price · ${hours} about hours`;
  if (price) return `${who(price)} about price`;
  if (hours) return `${who(hours)} about hours`;
  return null;
}

/** The platform owners usually add next, by the one they started on (Walter's 7, 9b). */
const NEXT_OF: Record<string, readonly string[]> = {
  facebook: ["instagram", "googlebusiness", "tiktok"],
  instagram: ["facebook", "tiktok", "googlebusiness"],
  tiktok: ["instagram", "facebook", "youtube"],
  googlebusiness: ["facebook", "instagram"],
  youtube: ["instagram", "tiktok"],
  linkedin: ["facebook", "instagram"],
};

/** Pure: the suggested next platform among those available, else the first available, else null. */
export function nextPlatform(
  connected: string | null,
  available: readonly string[],
): string | null {
  const wanted = (connected && NEXT_OF[connected]) || ["instagram", "facebook"];
  return wanted.find((p) => available.includes(p)) ?? available[0] ?? null;
}

/** "Most owners who start on Facebook get messages there too." */
export function nextWhy(connectedLabel: string): string {
  return `Most owners who start on ${connectedLabel} get messages there too.`;
}

/** Screen 8's chip: "Right now you're on Free · 1 account". */
export function onFreeChip(accounts: number): string {
  return `Right now you're on Free · ${accounts} account${accounts === 1 ? "" : "s"}`;
}

/** Screen 8's title: "Add Instagram and more" (no platform: "Add more accounts"). */
export function planTitle(label: string | null): string {
  return label ? `Add ${label} and more` : "Add more accounts";
}

/** 9b: "Solo has room for 2 more." */
export function roomLine(planName: string, room: number): string {
  if (room <= 0) return `${planName} is full. Each extra account is a small add-on.`;
  return `${planName} has room for ${room} more.`;
}

/** Screen 10's lines, in order (Walter's loader). */
export function danceLines(label: string): string[] {
  return [`Connecting ${label}`, "Reading its last 30 days", "Getting Today ready"];
}

/** Screen 11: "Facebook and Instagram are in. Here's what needs you." */
export function areInLine(labels: readonly string[]): string | null {
  const names = [...new Set(labels)];
  if (!names.length) return null;
  const list =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `${list} ${names.length === 1 ? "is" : "are"} in. Here's what needs you.`;
}

/** Screen 11's tip: "3 people asked about price this month." (null: none, or prices known). */
export function priceTip(askedAboutPrice: number, pricesKnown: boolean): string | null {
  if (pricesKnown || askedAboutPrice <= 0) return null;
  return `${askedAboutPrice} ${askedAboutPrice === 1 ? "person" : "people"} asked about price this month. Add them once and every reply gets them right.`;
}

/** Pure: how many of these messages ask about price (the same rule as the fact ask). */
export function priceAsks(texts: readonly string[]): number {
  return texts.filter((t) => editorFor(t) === "price").length;
}

/**
 * Screen 6's limit line, said in place (no toast): the plan's monthly replies (Free: 100) or the
 * AI budget running out. Only drafting stops; replies already written can still be sent.
 */
export function limitLine(input: {
  replies: {
    level: "ok" | "warn" | "reached";
    used: number;
    allowance: number;
    resets: string;
  } | null;
  aiCapReached: boolean;
}): string | null {
  const r = input.replies;
  if (r?.level === "reached") {
    return `Waggle has written all ${r.allowance} replies for this month. New ones wait until ${r.resets}. Replies already written can still be sent.`;
  }
  if (input.aiCapReached) {
    return "Waggle's AI budget for this month is used up, so it isn't writing new replies. Replies already written can still be sent.";
  }
  if (r?.level === "warn") return `You've used ${r.used} of ${r.allowance} replies this month.`;
  return null;
}

/**
 * A DM's reply window, said on its card (owner, 7 Dec): "closes in 3 h" / "closes in 40 min",
 * only while it's open and under a day away. Real urgency only: null once closed or unknown.
 */
export function closesIn(closesAt: string | null, now: Date): string | null {
  if (!closesAt) return null;
  const mins = Math.floor((new Date(closesAt).getTime() - now.getTime()) / 60_000);
  if (mins <= 0 || mins >= 24 * 60) return null;
  if (mins < 60) return `closes in ${Math.max(1, mins)} min`;
  return `closes in ${Math.floor(mins / 60)} h`;
}

/**
 * "1 of 4 ready" (owner, 7 Dec): replies written or sent here, out of what was waiting when the
 * screen opened, so it moves the moment a fact turns into a reply ("answered" stayed at 0 next to
 * "Send 1 reply").
 */
export function readyOf(ready: number, total: number): string | null {
  return total > 1 ? `${Math.min(ready, total)} of ${total} ready` : null;
}
