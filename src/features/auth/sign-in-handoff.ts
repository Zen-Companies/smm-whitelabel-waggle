// Onboarding Fix 8 (approved 4 Dec): leaving Instagram's or Facebook's own browser signed in. At
// Connect, the in-app card's button copies a one-time sign-in link: made on tap, it works once, for
// 10 minutes, for the login that made it, and lands on /connect with "You're in Safari now.
// Connect Instagram." A used or expired link goes to sign-in with "You switched browsers." Pure and
// client-safe (no node:crypto); the server half is tenants/sign-in-handoff-server.ts.

import type { BreakerApp } from "./in-app-browser";

/** How long a sign-in link works (board: "The link works once, for 10 minutes"). */
export const HANDOFF_TTL_MS = 10 * 60_000;
/** Links one login may make in an hour. */
export const HANDOFF_PER_HOUR = 5;
export const HANDOFF_WINDOW_MS = 60 * 60_000;

export const HANDOFF_PLATFORMS = ["instagram", "facebook", "tiktok"] as const;
export type HandoffPlatform = (typeof HANDOFF_PLATFORMS)[number];

/** Where a used, expired or unknown link goes: sign-in, saying why, then on to Connect. */
export const HANDOFF_FAILED_PATH = "/login?from=switch&next=%2Fconnect";

/** Pure: the platform the card stood in for, from the app whose browser it is. */
export function handoffPlatform(app: BreakerApp): HandoffPlatform {
  if (app === "Instagram") return "instagram";
  if (app === "TikTok") return "tiktok";
  return "facebook";
}

/** Pure: a platform from a link or a form, only one of the three; else null. */
export function parseHandoffPlatform(value: unknown): HandoffPlatform | null {
  return HANDOFF_PLATFORMS.find((p) => p === value) ?? null;
}

/** Pure: a token as made (32 random bytes, base64url): anything else is refused unread. */
export function isHandoffToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

/** Pure: the link to copy. */
export function handoffUrl(appUrl: string, token: string): string {
  return `${appUrl.replace(/\/$/, "")}/auth/handoff?token=${encodeURIComponent(token)}`;
}

/** Pure: where the link lands once signed in (the line shows once, from `switched`). */
export function handoffLanding(platform: HandoffPlatform): string {
  return `/connect?switched=${platform}`;
}

/** Pure: whether one more link may be made, given how many this login made in the last hour. */
export function mayMakeHandoff(madeLastHour: number): boolean {
  return madeLastHour < HANDOFF_PER_HOUR;
}

/** Pure: a stored link still works: not used, not expired. */
export function handoffUsable(
  row: { expires_at: string; used_at: string | null },
  now: Date,
): boolean {
  return row.used_at === null && new Date(row.expires_at).getTime() > now.getTime();
}

/** Pure: "You're in Safari now. Connect Instagram." */
export function switchedLine(browser: string, platformLabel: string): string {
  return `You're in ${browser} now. Connect ${platformLabel}.`;
}
