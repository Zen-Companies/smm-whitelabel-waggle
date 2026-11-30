import { parseStartParam } from "@/lib/checkout-link";
import type { ExampleId } from "./inbox-tour-examples";

// Quick tour in the Inbox before the card (board "Quick tour in the Inbox before the card",
// approved 1 Dec; replaces "Waggle in 10 seconds" and the separate start screen). A card-first
// Owner without a free month lands on /inbox in example mode: the real Inbox layout with four
// example conversations (browser only) and a 3-step tour, clicks only. After step 3, or Skip tour,
// /plan is the free-month offer. Pure, tested: the seen-once cookie, where each page goes before
// the card, and the tour's steps.

/** The cookie that remembers which logins have taken the tour (so it shows once per login). */
export const TOUR_SEEN_COOKIE = "waggle-tour-seen";
/** Logins remembered in this browser (a shared computer keeps the newest few). */
const TOUR_SEEN_MAX = 5;
const UUID = /^[0-9a-f-]{36}$/i;

const seenList = (cookie: string | null | undefined): string[] =>
  (cookie ?? "")
    .split(".")
    .map((s) => s.trim())
    .filter((s) => UUID.test(s));

/** Pure: this login has taken (or skipped) the tour in this browser. */
export function tourSeen(cookie: string | null | undefined, userId: string): boolean {
  return seenList(cookie).includes(userId);
}

/** Pure: the cookie's new value once this login has taken the tour (newest last, at most 5). */
export function withTourSeen(cookie: string | null | undefined, userId: string): string {
  const list = seenList(cookie).filter((id) => id !== userId);
  if (UUID.test(userId)) list.push(userId);
  return list.slice(-TOUR_SEEN_MAX).join(".");
}

export const TOUR_PATH = "/inbox";
export const OFFER_PATH = "/plan";

/** Where a page goes before the card: the tour, the offer, or another page. */
export type PreCardRoute = { kind: "tour" } | { kind: "offer" } | { kind: "redirect"; to: string };

/** Pure: `?pick=team` when the address picked Team (start=team or pick=team), else nothing. */
export function pickQuery(params: URLSearchParams): string {
  return parseStartParam(params.get("start") ?? params.get("pick")) === "team" ? "?pick=team" : "";
}

/**
 * Pure: what a card-first Owner without a free month sees on `path` (with its query).
 * /inbox is the tour the first time (or with `?tour=1`, "See the tour again"), /plan the offer;
 * every other page goes to the tour first, then to /plan. A Team pick rides along.
 */
export function preCardRoute(path: string, seen: boolean): PreCardRoute {
  const url = new URL(path || "/", "http://waggle.local");
  const q = pickQuery(url.searchParams);
  if (url.pathname === TOUR_PATH) {
    if (!seen || url.searchParams.get("tour") === "1") return { kind: "tour" };
    return { kind: "redirect", to: `${OFFER_PATH}${q}` };
  }
  if (url.pathname === OFFER_PATH) return { kind: "offer" };
  return { kind: "redirect", to: `${seen ? OFFER_PATH : TOUR_PATH}${q}` };
}

/** Pure: who gets the tour and the offer: the Owner of a card-first organization not started. */
export function seesPreCard(input: {
  access: { open: true } | { open: false; reason: string };
  isOwner: boolean;
}): boolean {
  return !input.access.open && input.access.reason === "start" && input.isOwner;
}

// ── The tour ──────────────────────────────────────────────────────────────────────────────────

export type TourStep = 1 | 2 | 3;

export interface TourState {
  step: TourStep;
  /** The open conversation. */
  open: ExampleId;
  /** Step 2: Send tapped ("✓ Sent (example)"). */
  sent: boolean;
  /** Step 2: Sam answered ("Perfect, thank you!"). */
  thanked: boolean;
  /** Step 3: Add to answers tapped ("Saved ✓"). */
  saved: boolean;
  /** Finished or skipped: off to /plan. */
  done: boolean;
}

export type TourAction =
  | { type: "next" }
  | { type: "send" }
  | { type: "thanked" }
  | { type: "add" }
  | { type: "skip" }
  | { type: "open"; id: ExampleId };

export const TOUR_START: TourState = {
  step: 1,
  open: "sam",
  sent: false,
  thanked: false,
  saved: false,
  done: false,
};

/**
 * Pure: the tour's steps. 1 Next → 2 on Sam; Send → Sent, then Sam answers → 3 on Alex; Add to
 * answers → Saved; Next → done. Skip ends it from any step. Only the step's own action moves it.
 */
export function tourReducer(s: TourState, a: TourAction): TourState {
  if (s.done) return s;
  switch (a.type) {
    case "skip":
      return { ...s, done: true };
    case "next":
      if (s.step === 1) return { ...s, step: 2, open: "sam" };
      if (s.step === 3 && s.saved) return { ...s, done: true };
      return s;
    case "send":
      return s.step === 2 && !s.sent ? { ...s, sent: true } : s;
    case "thanked":
      return s.step === 2 && s.sent ? { ...s, thanked: true, step: 3, open: "alex" } : s;
    case "add":
      return s.step === 3 && !s.saved ? { ...s, saved: true } : s;
    case "open":
      // Looking at another example is fine; the step stays where it is.
      return { ...s, open: a.id };
  }
}

/** Pause after Send before Sam answers, then before step 3 opens Alex (ms). */
export const THANKS_MS = 900;
export const STEP3_MS = 1400;

export interface TourStepCopy {
  count: string;
  title: string;
  body: string;
}

/** The tooltip (computer) and bottom card (phone) words for each step. */
export const TOUR_STEPS: Record<TourStep, TourStepCopy> = {
  1: {
    count: "1 OF 3",
    title: "Messages from Instagram, Facebook, TikTok and Google land here.",
    body: "One list, newest and most urgent first.",
  },
  2: {
    count: "2 OF 3",
    title: "Waggle already wrote the reply. Tap Send.",
    body: "In your words, from your answers. Never makes up prices.",
  },
  3: {
    count: "3 OF 3",
    title: "Tap Add to answers. Waggle uses it every time.",
    body: "In the tour the answer is filled in for you. For real, you write it once; Waggle never invents prices.",
  },
};

/** Pure: the address /plan opens at the end of the tour (Team pick kept). */
export function offerHref(pick: "solo" | "team"): string {
  return pick === "team" ? `${OFFER_PATH}?pick=team` : OFFER_PATH;
}

/** Pure: /plan's "See the tour again" (Team pick kept). */
export function tourAgainHref(pick: "solo" | "team"): string {
  return pick === "team" ? `${TOUR_PATH}?tour=1&pick=team` : `${TOUR_PATH}?tour=1`;
}
