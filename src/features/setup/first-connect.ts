// First connect in setup (canvas board approved 20 Nov): step 2's edge cases and step 3's
// questions from the customers' own messages. Pure, tested.

import { breakerApp, type BreakerApp } from "@/features/auth";
import { isPlatformId, platformLabel } from "@/lib/social/platforms";
import { BUSINESS_KINDS, QUESTION_MAX } from "./starter";

/** A platform's name for these lines ("Your account" for an unknown one). */
const connectLabel = (id: string) => (isPlatformId(id) ? platformLabel(id) : "Your account");

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Pure: the page is open inside a browser that breaks the connect (Instagram's, Facebook's,
 * Messenger's, or TikTok's since 27 Nov), where the ads land. Returns which one, or null.
 */
export function isInAppBrowser(ua: string | null | undefined): BreakerApp | null {
  return breakerApp(ua);
}

export type ConnectProblem =
  /**
   * A personal Instagram: only Zernio's `personal_account_not_supported` says so (Fix 3b, 4 Dec).
   * Every other Instagram failure gets its own plain reason.
   */
  | { kind: "instagram-personal" }
  /**
   * Facebook came back with no Page (Zernio `no_facebook_pages`, or `error_reason`
   * `no_pages_granted`). `why` from Zernio's `error_reason` (Fix 3b): `declined` when the Pages
   * permission was turned down (`pages_permission_declined`), `not-admin` when Pages were ticked but
   * Meta listed none the user manages (`granted_pages_not_listed`), else `unknown` (today's words).
   */
  | { kind: "facebook-no-page"; why: "declined" | "not-admin" | "unknown" }
  /** The owner closed or declined the platform's sign-in (23 Nov): Try again. */
  | { kind: "cancelled"; platform: string }
  /** Free's accounts are all in use (23 Nov): the Solo card in place, not the plan page. */
  | { kind: "free-full" }
  /**
   * The platform's sign-in came back with an error (Fix 3b): "Instagram didn't connect: <reason>"
   * when the code says why, else "Facebook didn't connect" with a plain sentence. Never Zernio's
   * own `error_message`.
   */
  | { kind: "didnt-connect"; platform: string; reason: string | null; body: string }
  /** One of our own connect errors (`connect_error`): said in the connect banner's words. */
  | { kind: "message"; text: string; platform: string | null };

/**
 * The sign-in was declined or closed: Zernio's `oauth_denied`, with the platform's own
 * `access_denied` / `user_denied` when sent, or `is_user_fixable=true` ("when the platform reported
 * that the user cancelled or declined"). docs.zernio.com/connect/get-connect-url, "Error details".
 */
const DENIED = new Set(["access_denied", "user_denied"]);

/** What a failed connect says, from Zernio's `error` (docs.zernio.com/connect/get-connect-url). */
export interface ConnectReason {
  /** After "Instagram didn't connect: ". */
  reason: string;
  body: string;
}

/**
 * Pure: a plain reason for Zernio's connect `error` codes (docs.zernio.com/connect/get-connect-url,
 * "Error values"; the list is not exhaustive, so an unknown code is null and reads as a generic
 * failure). `label` is the platform's name. Never Zernio's raw `error_message`.
 */
export function connectReason(error: string, label: string): ConnectReason | null {
  switch (error) {
    // The sign-in's state didn't check out: in practice a window left open too long (Business
    // login: `invalid_state` with `state_expired`, "after the 30-minute window").
    case "invalid_state":
      return {
        reason: "the sign-in link expired",
        body: `That happens when the ${label} window stays open a while. Try again and it opens fresh. Nothing was lost.`,
      };
    // An oauth_denied the platform didn't call a cancel ("every upstream OAuth error collapses
    // into oauth_denied").
    case "oauth_denied":
      return {
        reason: `${label} stopped the sign-in`,
        body: `${label} didn't let the sign-in finish. Try again, and make sure you log in to your business's ${label}.`,
      };
    // The platform refused or couldn't finish on its side ("Meta refuses the code", token exchange).
    case "connection_failed":
    case "token_exchange_failed":
    case "invalid_callback":
    case "internal_error":
      return {
        reason: `${label} is busy, try in a minute`,
        body: `${label} didn't finish the sign-in on its side. Nothing was saved, so you can try again in a minute.`,
      };
    // Billing and limits on the connection layer: Waggle's to fix, never the owner's.
    case "payment_required":
    case "account_limit_exceeded":
    case "platform_account_limit":
    case "profile_limit_exceeded":
    case "account_suspended":
      return {
        reason: "it's on our side",
        body: `This one is ours to fix, not yours. Try again later, or connect another platform now.`,
      };
    case "account_mismatch":
    case "reconnect_account_mismatch":
      return {
        reason: "that's a different account",
        body: `You signed in to a different ${label} account from the one connected here. Sign in to the same one and try again.`,
      };
    case "missing_google_permissions":
    case "missing_tiktok_permissions":
      return {
        reason: "a permission was left off",
        body: `Try again and keep every box ticked on ${label}'s screen. Waggle needs them all to read and answer.`,
      };
    case "no_youtube_channel":
      return {
        reason: "no channel came back",
        body: "In Google's account list, pick the account that owns your YouTube channel, then try again.",
      };
    case "personal_account_not_supported":
      return {
        reason: "that's a personal account",
        body: `Waggle needs a business ${label} account. Switch to one, then try again.`,
      };
    default:
      return null;
  }
}

const NO_PAGE_WHY: Record<string, "declined" | "not-admin"> = {
  pages_permission_declined: "declined",
  granted_pages_not_listed: "not-admin",
};

/**
 * Pure: what went wrong when the connect flow sent the owner back. The flow appends `error`
 * (+ `error_reason`, `is_user_fixable`, `platform_error*`) and `platform` on failure; ours are
 * `connect_error`. `bannerText` is the accounts feature's wording for the same params, used only
 * for ours: Zernio's own `error_message` is never shown (Fix 3b).
 */
export function connectProblem(params: Params, bannerText: string | null): ConnectProblem | null {
  const error = first(params.error);
  const ours = first(params.connect_error);
  if (!error && !ours) return null;
  // Not a failure: an earlier request already finished the connection.
  if (error === "code_already_redeemed") return null;
  if (ours === "free_full") return { kind: "free-full" };
  const platform = first(params.platform) ?? first(params.connecting) ?? null;
  if (ours) return bannerText ? { kind: "message", text: bannerText, platform } : null;
  if (!error) return null;
  const reason = first(params.error_reason);
  if (error === "no_facebook_pages" || reason === "no_pages_granted") {
    return { kind: "facebook-no-page", why: (reason && NO_PAGE_WHY[reason]) || "unknown" };
  }
  if (error === "oauth_denied" && platform) {
    const theirs = first(params.platform_error);
    const theirReason = first(params.platform_error_reason);
    const declined =
      (theirs && DENIED.has(theirs)) ||
      (theirReason && DENIED.has(theirReason)) ||
      first(params.is_user_fixable) === "true";
    // Not Instagram: a bare oauth_denied stays a cancel (23 Nov).
    if (declined || platform !== "instagram") return { kind: "cancelled", platform };
  }
  if (error === "personal_account_not_supported" && platform === "instagram") {
    return { kind: "instagram-personal" };
  }
  // Zernio always sends `platform` on a failure; without one, a plain line.
  if (!platform) return { kind: "message", text: GENERIC_NO_PLATFORM, platform: null };
  const label = connectLabel(platform);
  const plain = connectReason(error, label);
  return {
    kind: "didnt-connect",
    platform,
    reason: plain?.reason ?? null,
    body:
      plain?.body ??
      `Something went wrong on ${label}'s side. Nothing was saved, so you can try again now.`,
  };
}

const GENERIC_NO_PLATFORM =
  "That didn't connect. Something went wrong on the platform's side. Nothing was saved, so you can try again now.";

/** Pure: "Instagram didn't connect: the sign-in link expired" / "Facebook didn't connect". */
export function didntConnectTitle(platform: string, reason: string | null): string {
  const label = connectLabel(platform);
  return reason ? `${label} didn't connect: ${reason}` : `${label} didn't connect`;
}

/** "Common for cafés": the business type the generic questions are for. */
const COMMON_FOR: Record<string, string> = {
  food: "cafés",
  beauty: "salons",
  shop: "shops",
  realestate: "real estate",
  fitness: "gyms",
  services: "local services",
};

/** Pure: "Common for cafés", "Common for dog grooming", or "Common questions". */
export function commonForLabel(kindKey: string | null, custom: string): string {
  if (kindKey === "other" && custom.trim()) return `Common for ${custom.trim().toLowerCase()}`;
  const what = kindKey ? COMMON_FOR[kindKey] : undefined;
  return what ? `Common for ${what}` : "Common questions";
}

export interface SeedItem {
  item: string;
  count: number;
}

/** One question step 3 starts with. */
export interface QuestionSeed {
  question: string;
  /** "14 people asked" when it came from their own customers. */
  asked: number | null;
  /** What an ambiguous question was about: one answer field each. */
  items: SeedItem[];
  /** Asked with no clear item ("not sure which"). */
  unsure: number;
  /** The chip: "14 people asked", "Common for cafés", "Suggested". */
  tag: string;
}

interface TopLike {
  question: string;
  count: number;
  items: SeedItem[];
  unsure: number;
}

/** Pure: "14 people asked" / "1 person asked". */
export function askedLabel(n: number): string {
  return n === 1 ? "1 person asked" : `${n} people asked`;
}

/**
 * Pure: step 3's questions. The customers' own come first, most asked first; fewer than 3 are
 * filled from the business type's usual ones (marked "Common for …"), skipping repeats.
 */
export function questionSeeds(
  top: TopLike[],
  fallback: readonly string[],
  commonFor: string,
  min = 3,
): QuestionSeed[] {
  const seen = new Set<string>();
  const out: QuestionSeed[] = [];
  for (const t of [...top].sort((a, b) => b.count - a.count)) {
    const question = t.question.replace(/\s+/g, " ").trim().slice(0, QUESTION_MAX);
    const key = question.toLowerCase();
    if (!question || seen.has(key)) continue;
    seen.add(key);
    const items = t.items.filter((i) => i.item.trim() && i.count > 0);
    out.push({
      question,
      asked: t.count,
      items,
      unsure: Math.max(0, t.unsure),
      tag: askedLabel(t.count),
    });
  }
  for (const q of fallback) {
    if (out.length >= min) break;
    if (seen.has(q.toLowerCase())) continue;
    seen.add(q.toLowerCase());
    out.push({ question: q, asked: null, items: [], unsure: 0, tag: commonFor });
  }
  return out;
}

/** Pure: "About: Winter menu box (6) · Oat latte (5) · not sure which (2)". */
export function aboutLine(items: SeedItem[], unsure: number): string {
  const parts = items.map((i) => `${i.item} (${i.count})`);
  if (unsure > 0) parts.push(`not sure which (${unsure})`);
  return parts.length ? `About: ${parts.join(" · ")}` : "";
}

/**
 * Pure: one answer per item, saved as one answer to the question (a price list):
 * "Winter menu box: $28, serves 2\nOat latte: $5.20". Items left blank are left out, so Waggle
 * never answers for them (no answer for an item → no draft, it goes to the owner).
 */
export function combineItemAnswers(rows: { item: string; answer: string }[]): string {
  return rows
    .map((r) => ({ item: r.item.trim(), answer: r.answer.replace(/\s+/g, " ").trim() }))
    .filter((r) => r.item && r.answer)
    .map((r) => `${r.item}: ${r.answer}`)
    .join("\n");
}

/** The business type's usual questions (step 1's kind; Something else when not picked). */
export function kindQuestions(kindKey: string | null): readonly string[] {
  return (
    BUSINESS_KINDS.find((k) => k.key === kindKey) ?? BUSINESS_KINDS[BUSINESS_KINDS.length - 1]
  ).questions;
}
