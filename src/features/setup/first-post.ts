// Quiet accounts, part 2 (board "Quiet accounts: the whole flow", approved 4 Dec): steps 2 "What's
// new at <business> this week?", 2b "Add a photo or video", 3 "Here's your post" and 4 "Your first
// post is live". The idea chips by tag, the one missing fact asked just in time, the photo rules
// per platform, where the first post goes, and the one free post without a card. Pure, tested;
// client-safe.

import type { ReadTag } from "./quiet-path";

/** How long "What's new this week?" may be (one line, like the composer's "about"). */
export const IDEA_MAX = 300;

export interface IdeaChip {
  emoji: string;
  label: string;
  /** What a tap puts in the box, for the owner to finish. */
  start: string;
}

const ENGAGEMENT_CHIPS: readonly IdeaChip[] = [
  { emoji: "💬", label: "Ask a question", start: "Ask people: " },
  { emoji: "⚖️", label: "This or that?", start: "This or that: " },
  { emoji: "⭐", label: "A customer favourite", start: "A customer favourite: " },
];

const BRAND_CHIPS: readonly IdeaChip[] = [
  { emoji: "👀", label: "Behind the scenes", start: "Behind the scenes: " },
  { emoji: "👋", label: "Meet the team", start: "Meet the team: " },
  { emoji: "📖", label: "Our story", start: "Our story: " },
];

/** The board's "Need an idea?" chips: brand gets its own; engagement and replies share. */
export function ideaChips(tag: ReadTag): readonly IdeaChip[] {
  return tag === "brand" ? BRAND_CHIPS : ENGAGEMENT_CHIPS;
}

// --- Missing facts, just in time -----------------------------------------------------------------

export const FACT_ASKS = ["name", "kind", "place"] as const;
export type FactAsk = (typeof FACT_ASKS)[number];

export const FACT_QUESTION: Record<FactAsk, string> = {
  name: "What’s your business called?",
  kind: "What kind of business is it?",
  place: "Where can people find you?",
};

export const FACT_PLACEHOLDER: Record<Exclude<FactAsk, "kind">, string> = {
  name: "Sunnyside Bakery",
  place: "Main St, Oakton",
};

const FINDING =
  /(?<![\p{L}\p{N}])(?:where|find us|visit|come (?:by|in|say)|location|address|directions|moved|moving|new (?:shop|store|place|spot|home)|(?:grand )?opening|open(?:s|ed)? (?:on|at|in)|market|pop[- ]?up|stall|near(?:by)?)(?![\p{L}\p{N}])/iu;

/** The idea is about finding them (a new place, a market, "come visit"). */
export const aboutFinding = (idea: string): boolean => FINDING.test(idea);

/**
 * Pure: the one fact this post needs that Waggle doesn't have, or null (ask nothing). The name,
 * then the kind, only when the account didn't give them; then "Where can people find you?" when
 * no address or area is saved and the post says where to find them: brand posts always do, others
 * only when the idea is about finding them. `done` holds what was saved or skipped already.
 */
export function factToAsk(input: {
  idea: string;
  tag: ReadTag;
  namePending: boolean;
  kindKnown: boolean;
  hasPlace: boolean;
  done: readonly FactAsk[];
}): FactAsk | null {
  const open = (f: FactAsk) => !input.done.includes(f);
  if (input.namePending && open("name")) return "name";
  if (!input.kindKnown && open("kind")) return "kind";
  if (!input.hasPlace && open("place") && (input.tag === "brand" || aboutFinding(input.idea))) {
    return "place";
  }
  return null;
}

// --- Photo or video --------------------------------------------------------------------------------

export const VIDEO_MAX_SECONDS = 60;
/** The Posts uploader's photo limit (5 MB); videos go straight to storage (1 GB). */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 1024 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png"] as const;
export const VIDEO_TYPES = ["video/mp4"] as const;
export const ACCEPT = [...PHOTO_TYPES, ...VIDEO_TYPES].join(",");

export const MEDIA_REQUIRED_LINE = "Instagram needs a photo or video.";

/** Instagram posts need a photo or video; Facebook takes text alone ("Skip, no photo"). */
export function mediaRule(platforms: readonly string[]): "required" | "optional" {
  return platforms.includes("instagram") ? "required" : "optional";
}

/** Why a picked file can't be used, or null. The board's "JPG, PNG, MP4 · up to 1 minute". */
export function mediaProblem(file: {
  type: string;
  size: number;
  seconds?: number | null;
}): string | null {
  const photo = (PHOTO_TYPES as readonly string[]).includes(file.type);
  const video = (VIDEO_TYPES as readonly string[]).includes(file.type);
  if (!photo && !video) return "Use a JPG or PNG photo, or an MP4 video.";
  if (file.size <= 0) return "That file is empty.";
  if (photo && file.size > PHOTO_MAX_BYTES) return "Use a photo under 5 MB.";
  if (video && file.size > VIDEO_MAX_BYTES) return "Use a video under 1 GB.";
  if (video && file.seconds != null && file.seconds > VIDEO_MAX_SECONDS) {
    return "Use a video up to 1 minute.";
  }
  return null;
}

/** "From your page": up to this many photos from the page's recent posts. */
export const PAGE_PHOTOS_MAX = 6;

export interface PagePhoto {
  id: string;
  picture: string;
  createdTime: string | null;
}

/** Pure: the first 6 posts with a picture (https only), newest first as listed. */
export function pagePhotos(
  posts: readonly {
    id: string;
    picture: string | null;
    createdTime: string | null;
    mediaType: string | null;
  }[],
): PagePhoto[] {
  const out: PagePhoto[] = [];
  for (const p of posts) {
    if (out.length >= PAGE_PHOTOS_MAX) break;
    if (!p.picture || !/^https:\/\//i.test(p.picture)) continue;
    out.push({ id: p.id, picture: p.picture, createdTime: p.createdTime });
  }
  return out;
}

// --- Where it goes, and the free post ---------------------------------------------------------------

/** The quiet path reads Facebook and Instagram pages; the first post goes there. */
export const FIRST_POST_PLATFORMS = ["facebook", "instagram"] as const;

export interface ConnectedAccount {
  id: string;
  platform: string;
  username: string | null;
  createdAt: string;
}

/**
 * Pure: the accounts the first post goes to, oldest connect first. Without a card it's the one
 * platform they connected (the first, should there be more); paid owners post to every connected
 * Facebook and Instagram account.
 */
export function firstPostDestinations<A extends ConnectedAccount>(
  accounts: readonly A[],
  noCard: boolean,
): A[] {
  const ok = accounts
    .filter((a) => (FIRST_POST_PLATFORMS as readonly string[]).includes(a.platform))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return noCard ? ok.slice(0, 1) : ok;
}

/** A post status that never went out: the free post can be used again. */
const NEVER_WENT = ["failed", "cancelled"];

/**
 * Pure: may this post go out? "paid": not on the no-card start, nothing to count. "free": the one
 * free post (not used yet, or the one used failed or was cancelled). "used": refused.
 */
export function freePostDecision(input: {
  onFree: boolean;
  claimedAt: string | null;
  firstPostStatus: string | null;
}): "paid" | "free" | "used" {
  if (!input.onFree) return "paid";
  if (!input.claimedAt) return "free";
  if (input.firstPostStatus && NEVER_WENT.includes(input.firstPostStatus)) return "free";
  return "used";
}

export const FREE_POST_USED =
  "Your free post is used. Pick a plan to post again, and to every account at once.";

// --- Step 4 --------------------------------------------------------------------------------------------

const EVERYWHERE = [
  { platform: "facebook", label: "Facebook" },
  { platform: "instagram", label: "Instagram" },
  { platform: "tiktok", label: "TikTok" },
  { platform: "googlebusiness", label: "Google Business Profile" },
] as const;

export const EVERYWHERE_PLATFORMS = EVERYWHERE.map((e) => e.platform);

const list = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** "Add Instagram, TikTok and Google Business Profile, and your next post goes to all of them…" */
export function addOthersLine(connected: readonly string[]): string {
  const others = EVERYWHERE.filter((e) => !connected.includes(e.platform)).map((e) => e.label);
  if (!others.length) return "Your next post can go to all of them at once.";
  return `Add ${list(others)}, and your next post goes to all of them at once.`;
}

/** The other places for "Where it goes", each with "+ Add". */
export function otherPlaces(connected: readonly string[]): { platform: string; label: string }[] {
  return EVERYWHERE.filter((e) => !connected.includes(e.platform)).map((e) => ({ ...e }));
}
