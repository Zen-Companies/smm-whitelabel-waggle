// "Finish on my computer" (board RPhoneConnectRescue, approved 9 Dec). A connect started on a
// phone that didn't finish can be finished on a computer: Waggle emails the owner's own login
// address a one-time link. It works once, for 30 minutes, for that login, business and platform;
// it signs them in on the computer and opens Connect with the platform ready. Pure and
// client-safe (no node:crypto); the server half is connect-finish-server.ts.

import { z } from "zod";

/** The platforms whose sign-in jumps into their own app on a phone (the rescue's three). */
export const FINISH_PLATFORMS = ["instagram", "facebook", "tiktok"] as const;
export type FinishPlatform = (typeof FINISH_PLATFORMS)[number];

/** What the phone's two calls take (connect-finish-actions.ts). */
export const checkFinishSchema = z.object({ platform: z.enum(FINISH_PLATFORMS) });
export const sendFinishSchema = checkFinishSchema.extend({
  attemptId: z.string().uuid().nullish(),
});

/** How long a link works (board: "The button works once, for 30 minutes"). */
export const FINISH_LINK_TTL_MS = 30 * 60_000;
/** Links one login may have sent in an hour. */
export const FINISH_LINKS_PER_HOUR = 3;
export const FINISH_WINDOW_MS = 60 * 60_000;

/** Where a used, expired, unknown or someone else's link goes (the page says which). */
export const FINISH_ENDED_PATH = "/connect/finish/ended";

/** Pure: why the email wasn't sent, in words. */
export function finishErrorText(error: "limit" | "failed"): string {
  return error === "limit"
    ? "That's a few links in an hour. Try again later."
    : "Couldn't send it. Please try again.";
}

/** Pure: one of the three platforms; else false. */
export function isFinishPlatform(p: unknown): p is FinishPlatform {
  return FINISH_PLATFORMS.some((f) => f === p);
}

/** Pure: a token as made (32 random bytes, base64url): anything else is refused unread. */
export function isFinishToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

/** Pure: the email's button link. */
export function finishLinkUrl(appUrl: string, token: string): string {
  return `${appUrl.replace(/\/$/, "")}/connect/finish?t=${encodeURIComponent(token)}`;
}

/** Pure: whether one more link may be sent, given how many this login made in the last hour. */
export function mayMakeFinishLink(madeLastHour: number): boolean {
  return madeLastHour < FINISH_LINKS_PER_HOUR;
}

/** Pure: a stored link still works: not used, not expired. */
export function finishLinkUsable(
  row: { expires_at: string; used_at: string | null },
  now: Date,
): boolean {
  return row.used_at === null && new Date(row.expires_at).getTime() > now.getTime();
}

/**
 * Pure: where the link lands once signed in. Setup's Connect step while the business has no
 * account and setup isn't done (each opens its "Before you connect" there; TikTok too since 9 Dec);
 * else Settings › Connected accounts. `finish` shows the "You started this on your phone" line.
 */
export function finishLanding(
  platform: FinishPlatform,
  state: { setupDone: boolean; hasAccounts: boolean },
): string {
  if (state.setupDone || state.hasAccounts) return `/settings/accounts?finish=${platform}`;
  return `/connect?finish=${platform}&before=${platform}`;
}

/** Pure: why a link didn't work, from the ended page's address. */
export type FinishEnded = "expired" | "other-login";
export function parseFinishEnded(value: unknown): FinishEnded {
  return value === "other-login" ? "other-login" : "expired";
}

/**
 * Pure: the "Didn't finish connecting <Platform>?" try to show, given the platform the finish
 * link opened. That one is being finished here, so its old note gives way to the finish line
 * (staging test, 9 Dec: both showed under the same tile).
 */
export function unfinishedBesideFinish<T extends { platform: string }>(
  unfinished: T | null,
  finishing: string | null,
): T | null {
  return unfinished && finishing && unfinished.platform === finishing ? null : unfinished;
}

/** Pure: the line on the computer once the link opened Connect. */
export function finishStartedLine(label: string): string {
  return `You started this on your phone. Sign in with ${label} here and you're done.`;
}

/** Pure: the "Check your email" words on the phone after sending. */
export function finishSentText(email: string, label: string): { title: string; body: string } {
  return {
    title: "Check your email on your computer",
    body: `We sent a link to ${email}. Open it on your computer to finish connecting ${label}. It works for 30 minutes.`,
  };
}

/** Pure: the email's words (board C1). */
export function finishEmailCopy(input: { firstName: string; business: string; label: string }): {
  subject: string;
  title: string;
  body: string;
  button: string;
  small: string;
} {
  return {
    subject: `Finish connecting ${input.label}`,
    title: `Finish connecting ${input.label}`,
    body: `Hi ${input.firstName}, open this on your computer to connect ${input.business}'s ${input.label}. It takes a minute.`,
    button: "Finish on this computer",
    small: "The button works once, for 30 minutes. Didn't ask for this? Ignore it.",
  };
}

/** Pure: the first word of the login's name, else "there". */
export function firstNameOf(meta: Record<string, unknown> | undefined): string {
  const full = typeof meta?.full_name === "string" ? meta.full_name.trim() : "";
  return full.split(/\s+/)[0]?.slice(0, 60) || "there";
}
