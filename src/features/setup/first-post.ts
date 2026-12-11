// Quiet accounts, part 2 (board "Quiet accounts: the whole flow", approved 4 Dec; owner's staging
// feedback 4 Dec): step 2 "What's new at <business> this week?" (the line, Need an idea?, and the
// photo or video, one page), 3 "Here's your post" and 4 "Your first post is live". The step order,
// the one missing fact asked just in time, the photo rules per platform, where the first post
// goes, and the one free post without a card. Pure, tested; client-safe.

import { platformLabel, platformOf } from "@/lib/social/platforms";
import type { ReadTag } from "./quiet-path";

const list = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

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

/**
 * What the post's platforms need (onboarding fix 2, from the posting layer's rules in
 * src/lib/social/platforms.ts): "video" when one takes videos only for the first post (TikTok,
 * YouTube), "required" when one needs a photo or video (Instagram), else "optional" (Facebook,
 * LinkedIn: text alone or with a photo). TikTok also takes photo carousels through the posting
 * layer, but the first post asks for a video there (board "Fix 2", approved 4 Dec).
 */
export type MediaRule = "video" | "required" | "optional";

/** Platforms the first post asks a video for. */
export const VIDEO_FIRST_PLATFORMS = ["tiktok", "youtube"] as const;

const isVideoFirst = (p: string) => (VIDEO_FIRST_PLATFORMS as readonly string[]).includes(p);

export interface MediaNeed {
  rule: MediaRule;
  /** The platform that sets the rule ("TikTok", "Instagram"); null when optional. */
  who: string | null;
}

/** Pure: the strictest need among the post's platforms. */
export function mediaNeed(platforms: readonly string[]): MediaNeed {
  const video = platforms.find(isVideoFirst);
  if (video) return { rule: "video", who: platformLabel(video) };
  const required = platforms.find((p) => platformOf(p)?.post?.mediaRequired);
  if (required) return { rule: "required", who: platformLabel(required) };
  return { rule: "optional", who: null };
}

/** Pure: the rule alone (the server's check). */
export function mediaRule(platforms: readonly string[]): MediaRule {
  return mediaNeed(platforms).rule;
}

/** "TikTok needs a video" (the heading), "Instagram needs a photo or video." (the line). */
export function mediaNeedLine(need: MediaNeed): string | null {
  if (need.rule === "video") return `${need.who} needs a video.`;
  if (need.rule === "required") return `${need.who} needs a photo or video.`;
  return null;
}

/** The photo or video picked for the post, as the writing page knows it. */
export type MediaState = "none" | "uploading" | "failed" | "ready";

/** Pure: may the writing page go on, and if not, the line it says in place. */
export function mediaGate(input: {
  rule: MediaRule;
  media: MediaState;
  /** What the picked file is (a page photo is an image). */
  kind?: "image" | "video" | null;
  /** Who sets the rule: "TikTok". Defaults to Instagram for "required". */
  who?: string | null;
}): { ok: true } | { ok: false; line: string } {
  if (input.media === "uploading") return { ok: false, line: "Wait for the upload to finish." };
  if (input.media === "failed") {
    return { ok: false, line: "That file didn’t upload. Remove it, or add another." };
  }
  if (input.rule === "video" && (input.media === "none" || input.kind !== "video")) {
    return { ok: false, line: `${input.who ?? "TikTok"} needs a video.` };
  }
  if (input.media === "none" && input.rule === "required") {
    return {
      ok: false,
      line: input.who ? `${input.who} needs a photo or video.` : MEDIA_REQUIRED_LINE,
    };
  }
  return { ok: true };
}

/** Pure (server): the post's media against the rule; null when it may go, else the line. */
export function mediaProblem(
  platforms: readonly string[],
  media: { type: "image" | "video" } | null,
): string | null {
  const need = mediaNeed(platforms);
  if (need.rule === "video" && media?.type !== "video") return mediaNeedLine(need);
  if (need.rule === "required" && !media) return mediaNeedLine(need);
  return null;
}

/** The file types the writing page takes for this rule: videos only for "video". */
export function mediaTypesFor<T extends readonly string[], V extends readonly string[]>(
  rule: MediaRule,
  types: { image: T; video: V },
): { image: readonly string[]; video: V } {
  return rule === "video" ? { image: [], video: types.video } : types;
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
  // Videos only (TikTok's first post): a photo is said, not silently skipped.
  if (!types.image.length && files.length && files.every((f) => f.type.startsWith("image/"))) {
    return { error: "This post needs a video. Use an MP4, MOV or WebM video." };
  }
  const first = usable[0];
  if (!first)
    return {
      error: types.image.length
        ? "That file can’t be posted. Use a JPG, PNG or WebP photo, or an MP4, MOV or WebM video."
        : "That file can’t be posted. Use an MP4, MOV or WebM video.",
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

/**
 * "From your page" is shown only where the account's own posts can be listed
 * (docs.zernio.com/accounts/get-account-posts, read 4 Dec: Facebook, Instagram, LinkedIn and
 * others; 400 "platform does not support posts listing" elsewhere) and the post takes a photo.
 * Not TikTok: its first post needs a video, and a listed TikTok's picture is only a thumbnail.
 */
export const PAGE_PHOTO_PLATFORMS = ["facebook", "instagram", "linkedin"] as const;

/** Pure: show "From your page" for this platform with this rule. */
export function pagePhotosShown(platform: string | null | undefined, rule: MediaRule): boolean {
  if (!platform || rule === "video") return false;
  return (PAGE_PHOTO_PLATFORMS as readonly string[]).includes(platform);
}

/**
 * Platforms whose own posts can be listed (the same docs page), for the idea drafts' themes.
 * TikTok lists only its newest page; that's enough here.
 */
export const LISTED_POST_PLATFORMS = [
  "facebook",
  "instagram",
  "linkedin",
  "tiktok",
  "youtube",
  "bluesky",
  "pinterest",
] as const;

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

/**
 * Onboarding fix 2 (board "Fix 2", approved 4 Dec): the first post goes to the platform they
 * connected, whatever it is, as long as Waggle can post there (the posting layer has rules for
 * it and it isn't "soon"). Facebook and Instagram, as before, plus TikTok, LinkedIn and the rest.
 */
export function canFirstPost(platform: string): boolean {
  const p = platformOf(platform);
  return !!p?.post && p.kind !== "soon" && p.connect !== "none";
}

/** The platforms the quiet path started with; kept for the offer's order. */
export const FIRST_POST_PLATFORMS = ["facebook", "instagram"] as const;

export interface ConnectedAccount {
  id: string;
  platform: string;
  username: string | null;
  createdAt: string;
}

/**
 * Pure: the accounts the first post goes to, oldest connect first. Without a card it's the one
 * platform they connected, whatever it is (the first, should there be more): the one free post.
 * Paid owners post to every connected account Waggle can post to, except the video-only ones
 * (TikTok, YouTube) when there's also one that takes a photo or words: one post can't suit both,
 * and those are posted to from Posts. With only video-only accounts, those.
 */
export function firstPostDestinations<A extends ConnectedAccount>(
  accounts: readonly A[],
  noCard: boolean,
): A[] {
  const ok = accounts
    .filter((a) => canFirstPost(a.platform))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (noCard) return ok.slice(0, 1);
  const others = ok.filter((a) => !isVideoFirst(a.platform));
  return others.length ? others : ok;
}

/** "Your first post on TikTok": the destinations' names ("Facebook and Instagram"). */
export function destinationNames(platforms: readonly string[]): string {
  return list([...new Set(platforms)].map(platformLabel));
}

/**
 * Pure: the words on the post button: "Post to TikTok" for one platform, "Post now" for more.
 */
export function postButtonLabel(platforms: readonly string[]): string {
  const one = [...new Set(platforms)];
  return one.length === 1 ? `Post to ${platformLabel(one[0])}` : "Post now";
}

/** A post status that never went out: the first post can be made again. */
export const NEVER_WENT = ["failed", "cancelled"];

/**
 * Pure: may this post go out? "paid": not on the no-card start. "free": on Free (decision 6,
 * combined onboarding, 5 Dec): a Free owner posts by hand to their 1 connected account as often
 * as they like (the destinations are that one account); scheduling and posting everywhere stay
 * with Solo. Before 5 Dec only the first post was free.
 */
export function freePostDecision(input: { onFree: boolean }): "paid" | "free" {
  return input.onFree ? "free" : "paid";
}

/**
 * Pure: the post just sent becomes the business's first post (tenants.first_post_id, which setup's
 * "Your first post is live" and What's waiting show) only while there's none that went out.
 */
export function becomesFirstPost(before: { status: string } | null): boolean {
  return !before || NEVER_WENT.includes(before.status);
}

/** TikTok asks the owner's consent on every post (the composer's tick, the same words). */
export const CONSENT_LINE =
  "I’ve checked this post and agree to publish it to TikTok. It posts publicly.";
export const CONSENT_NEEDED = "Tick the box to agree to publish it to TikTok first.";

/** Pure: a destination needs the consent tick (the posting layer's consentRequired: TikTok). */
export function needsConsentFor(platforms: readonly string[]): boolean {
  return platforms.some((p) => platformOf(p)?.post?.consentRequired === true);
}

// --- Step 4 --------------------------------------------------------------------------------------------

const EVERYWHERE = [
  { platform: "facebook", label: "Facebook" },
  { platform: "instagram", label: "Instagram" },
  { platform: "tiktok", label: "TikTok" },
  { platform: "googlebusiness", label: "Google Business Profile" },
] as const;

export const EVERYWHERE_PLATFORMS = EVERYWHERE.map((e) => e.platform);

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

/**
 * Onboarding P10 (owner, 11 Dec): back from the free month's checkout opened by "+ Add" on the
 * post's preview (?connect=<platform>), the first post carries on connecting that platform. Pure:
 * the platform to connect now, or null (no card yet, not one to add, or connected already).
 */
export function resumeConnect(input: {
  connect: unknown;
  noCard: boolean;
  connected: readonly string[];
}): string | null {
  if (input.noCard || typeof input.connect !== "string") return null;
  return otherPlaces(input.connected).some((o) => o.platform === input.connect)
    ? input.connect
    : null;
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
