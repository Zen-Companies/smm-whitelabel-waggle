import "server-only";
import { mobileContext } from "@/lib/mobile/context";
import { platformLabel } from "@/lib/social/platforms";

/**
 * The switch: platforms the phone app can't connect yet. Facebook: one Page per business (approved
 * 8 Dec) is kept by our own Page picker, which needs a website login and a cookie, and the app's
 * sign-in window has neither. Take it out only once the app can pick one Page itself: without it
 * here, startConnect would come back to the app before any Page was picked.
 */
const NOT_IN_APP: readonly string[] = ["facebook"];

/** Why the app can't connect this platform, in its own words; null when it can. */
export function notInApp(platform: string): string | null {
  if (!NOT_IN_APP.includes(platform)) return null;
  return `${platformLabel(platform)} can't be connected in the app yet. Connect it on the Waggle website.`;
}

/** The ones that can be connected where this runs: all on the website, not all in the app. */
export const connectableHere = (platforms: readonly string[]): string[] =>
  platforms.filter((p) => !mobileContext() || !notInApp(p));
