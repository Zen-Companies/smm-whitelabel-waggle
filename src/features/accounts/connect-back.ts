// Back from Instagram on a phone (board "Back from Instagram on a phone", approved 14 Dec). Pure:
// no I/O.
//
// On a phone, Instagram's (and Facebook's, TikTok's) sign-in often opens the platform's app, and
// after Allow the app opens our return address in its own browser, which was never signed in to
// Waggle. So the return address of these three platforms is a small page, /connect/back, that
// works signed out: signed in, it passes straight on to the real return address (computers see
// nothing new); signed out, it says the platform is connected, opens the same address in Safari
// or Chrome (still signed in there) and, if the phone won't switch, offers "Back to Waggle" with
// a one-time sign-in made when the owner tapped Continue.

import { FACEBOOK_RETURN_PATH } from "./facebook-page";
import { DEFAULT_RETURN, withParams } from "./connect-return";

export const CONNECT_BACK_PATH = "/connect/back";

/** How long the return's one-time sign-in works (decision 2): an Instagram login can take a while. */
export const CONNECT_BACK_TTL_MS = 15 * 60_000;

/** The platforms whose app takes over the sign-in on a phone (decision 3: all three). */
const BACK_PLATFORMS = new Set(["instagram", "facebook", "tiktok"]);

/** Pure: whether this platform's connect returns through /connect/back. */
export function usesConnectBack(platform: string): boolean {
  return BACK_PLATFORMS.has(platform);
}

/** Pages the real return address may be (the connect's own return pages, the new tab, Facebook's). */
const TARGET_PAGES = [
  "/settings",
  "/setup",
  "/connect",
  "/today",
  "/inbox",
  "/posts",
  "/automations",
  "/contacts",
  "/insights",
  "/teach",
  "/catch-up",
];

const BASE = "https://waggle.invalid";

/**
 * Pure: the real return address carried in `to`, checked: a same-site path on a connect return
 * page, the new tab's /connect/done or Facebook's return, with its query kept (it carries
 * `connecting`, `back`, `via`…). Anything else: null.
 */
export function safeBackTarget(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw || raw.length > 1000) return null;
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  if (raw.includes("\\") || /[\u0000-\u001f\u007f]/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw, BASE);
  } catch {
    return null;
  }
  if (url.origin !== BASE) return null;
  const path = url.pathname;
  if (path === CONNECT_BACK_PATH || path.startsWith(`${CONNECT_BACK_PATH}/`)) return null;
  const ok =
    path === "/connect/done" ||
    path === FACEBOOK_RETURN_PATH ||
    TARGET_PAGES.some((p) => path === p || path.startsWith(`${p}/`));
  if (!ok) return null;
  return `${path}${url.search}`;
}

/** Our own params on /connect/back; everything else on it is Zernio's, passed on. */
const OURS = new Set(["to", "k", "sw"]);

/** Pure: the address Zernio sends the sign-in back to: /connect/back with the real one in `to`. */
export function connectBackHref(target: string, token: string | null): string {
  return withParams(CONNECT_BACK_PATH, { to: target, k: token });
}

type Params = URLSearchParams | Record<string, string | string[] | undefined>;

function entries(params: Params): [string, string][] {
  if (params instanceof URLSearchParams) return [...params.entries()];
  const out: [string, string][] = [];
  for (const [key, v] of Object.entries(params)) {
    const value = Array.isArray(v) ? v[0] : v;
    if (value !== undefined) out.push([key, value]);
  }
  return out;
}

function get(params: Params, key: string): string | undefined {
  return entries(params).find(([k]) => k === key)?.[1];
}

/**
 * Pure: where /connect/back passes the browser on to: the real return address with Zernio's
 * params added (a name both carry takes Zernio's, as on today's return). Our `to`, `k` and `sw`
 * never travel on.
 */
export function forwardHref(params: Params): string {
  const target = safeBackTarget(get(params, "to")) ?? DEFAULT_RETURN;
  const url = new URL(target, BASE);
  for (const [key, value] of entries(params)) {
    if (!OURS.has(key)) url.searchParams.set(key, value);
  }
  const query = url.searchParams.toString();
  return `${url.pathname}${query ? `?${query}` : ""}`;
}

/** Pure: the platform this return is for: Zernio's `platform` or `connected`, else ours. */
export function backPlatform(params: Params): string {
  const target = safeBackTarget(get(params, "to"));
  const fromTarget = target ? new URL(target, BASE).searchParams : null;
  return (
    get(params, "platform") ??
    get(params, "connected") ??
    fromTarget?.get("connecting") ??
    fromTarget?.get("platform") ??
    "instagram"
  );
}

/** Pure: whether the platform said yes (no error from Zernio, or one that means it's already done). */
export function backSucceeded(params: Params): boolean {
  const error = get(params, "error");
  return !error || error === "code_already_redeemed";
}

/**
 * Pure: the address that opens this same return in Safari or Chrome: /connect/back without the
 * one-time sign-in (the other browser is signed in and never needs it), marked `sw=1` so the
 * connect try records that the switch worked.
 */
export function switchTarget(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.pathname !== CONNECT_BACK_PATH) return null;
  url.searchParams.delete("k");
  url.searchParams.set("sw", "1");
  return url.toString();
}

/** How the owner got back, saved on the connect try (board: "Which case happened"). */
export type ReturnVia = "same_browser" | "switched" | "signed_out" | "signed_in_here";

/** Pure: a signed-in visit's case: came through the switch (`sw=1`), else the same browser. */
export function signedInVia(params: Params): ReturnVia {
  return get(params, "sw") === "1" ? "switched" : "same_browser";
}
