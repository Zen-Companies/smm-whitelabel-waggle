// Quiet accounts, part 2 (board "Quiet accounts: the whole flow", approved 4 Dec; owner's staging
// feedback 4 Dec): step 2 "What's new at <business> this week?" (the line, Need an idea?, and the
// photo or video, one page), 3 "Here's your post" and 4 "Your first post is live". The step order,
// the one missing fact asked just in time, the photo rules per platform, where the first post
// goes, and the one free post without a card. Pure, tested; client-safe.

import type { ReadTag } from "./quiet-path";

/** How long "What's new this week?" may be (one line, like the composer's "about"). */
export const IDEA_MAX = 300;

// --- Steps -----------------------------------------------------------------------------------------

/** write: the line, an idea and the photo, one page. post: Here's your post. live: it went out. */
export const FIRST_POST_STEPS = ["write", "post", "live"] as const;
export type FirstPostStep = (typeof FIRST_POST_STEPS)[number];

/** Where the page opens: a saved post on the writing page, a sent first post on live. */
export function firstStep(input: { saved: boolean; posted: boolean }): FirstPostStep {
  if (input.saved) return "write";
  return input.posted ? "live" : "write";
}

/** ← Back from a step: the step before it, or null (leave the page). */
export function stepBefore(step: FirstPostStep): FirstPostStep | null {
  return step === "post" ? "write" : null;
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

/** A photo copied from the page ("From your page") may be this big (the Posts photo limit). */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

export const MEDIA_REQUIRED_LINE = "Instagram needs a photo or video.";

/** Instagram posts need a photo or video; Facebook takes text alone. */
export function mediaRule(platforms: readonly string[]): "required" | "optional" {
  return platforms.includes("instagram") ? "required" : "optional";
}

/** The photo or video picked for the post, as the writing page knows it. */
export type MediaState = "none" | "uploading" | "failed" | "ready";

/** Pure: may the writing page go on, and if not, the line it says in place. */
export function mediaGate(input: {
  rule: "required" | "optional";
  media: MediaState;
}): { ok: true } | { ok: false; line: string } {
  if (input.media === "uploading") return { ok: false, line: "Wait for the upload to finish." };
  if (input.media === "failed") {
    return { ok: false, line: "That file didn’t upload. Remove it, or add another." };
  }
  if (input.media === "none" && input.rule === "required") {
    return { ok: false, line: MEDIA_REQUIRED_LINE };
  }
  return { ok: true };
}

/**
 * Pure: the one file the first post takes from a pick or a drop, by the composer's types (photos
 * and videos as Posts takes them). The first usable file wins; a note when some were left out.
 */
export function pickOneFile<F extends { type: string }>(
  files: readonly F[],
  types: { image: readonly string[]; video: readonly string[] },
): { file: F; kind: "image" | "video"; note: string | null } | { error: string } {
  const usable = files.filter(
    (f) =>
      types.image.includes(f.type) || types.video.includes(f.type) || f.type.startsWith("video/"),
  );
  const first = usable[0];
  if (!first)
    return {
      error:
        "That file can’t be posted. Use a JPG, PNG or WebP photo, or an MP4, MOV or WebM video.",
    };
  return {
    file: first,
    kind: types.image.includes(first.type) ? "image" : "video",
    note:
      files.length > 1
        ? "Your first post takes one photo or video. The first one was added."
        : null,
  };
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

/** ?from= on the plan page when "+ Add" was tapped on the post's preview: Back returns to it. */
export const FIRST_POST_FROM = "first-post";

/**
 * Pure: where "+ Add <platform>" on the preview goes. Without a card: the plan page, which
 * connects that platform right after the card and whose Back returns to the post. With a plan:
 * straight to connecting accounts.
 */
export function addPlaceHref(platform: string, noCard: boolean): string {
  const p = encodeURIComponent(platform);
  return noCard ? `/connect-more?from=${FIRST_POST_FROM}&connect=${p}` : "/settings/accounts";
}
