// The browser's side of a connect tap (owner's request, 8 Dec). Browser only: every function
// reads window, document or storage when called, never at import.
//
// At the tap: a short-lived cookie with what only the browser knows (viewport, pixel ratio,
// language, time zone, cookies on, home-screen app, time on the screen), read once by the connect
// start; and a marker in localStorage (platform + time) so the page can tell when the owner comes
// back without finishing.

import { CONNECT_CLIENT_COOKIE, type ClientPayload } from "./connect-device";
import { readTapMarker, type TapMarker } from "./connect-insight";

export const TAP_MARKER_KEY = "waggle:connect-tap";
/** Fired on window when the server recorded a come-back: detail is CameBack. */
export const CAME_BACK_EVENT = "waggle:connect-came-back";

export interface CameBack {
  attemptId: string;
  platform: string;
  awayMs: number;
}

let screenStartedAt: number | null = null;

/** A new screen is showing (the path changed): the time before a tap counts from here. */
export function markScreenStart(now: number = Date.now()): void {
  screenStartedAt = now;
}

/** What the browser adds to the try (best effort; anything it can't read is left out). */
export function clientPayload(now: number = Date.now()): ClientPayload {
  const p: ClientPayload = {};
  try {
    p.vw = Math.round(window.innerWidth);
    p.vh = Math.round(window.innerHeight);
    p.dpr = Math.round((window.devicePixelRatio || 1) * 100) / 100;
    if (navigator.language && /^[A-Za-z0-9-]{1,35}$/.test(navigator.language)) {
      p.lang = navigator.language;
    }
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && /^[A-Za-z0-9_+\-/]{1,64}$/.test(tz)) p.tz = tz;
    p.cookies = navigator.cookieEnabled;
    const nav = navigator as Navigator & { standalone?: boolean };
    p.standalone =
      nav.standalone === true || window.matchMedia?.("(display-mode: standalone)").matches === true;
    if (screenStartedAt !== null && now >= screenStartedAt)
      p.ms = Math.round(now - screenStartedAt);
  } catch {
    // an old or locked-down browser: what was read so far
  }
  return p;
}

/** At the tap: the payload for the connect start, in a 5-minute cookie (plain forms carry it). */
export function noteConnectTap(): void {
  try {
    const value = encodeURIComponent(JSON.stringify(clientPayload()));
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${CONNECT_CLIENT_COOKIE}=${value}; Max-Age=300; Path=/; SameSite=Lax${secure}`;
  } catch {
    // cookies off: the server still parses the user agent
  }
}

/** Leaving for the sign-in: remember the platform and when, to notice a come-back. */
export function rememberTap(platform: string, now: number = Date.now()): void {
  try {
    const marker: TapMarker = { platform, at: now };
    localStorage.setItem(TAP_MARKER_KEY, JSON.stringify(marker));
  } catch {
    // private window or blocked storage: no come-back for this try
  }
}

export function readTap(): TapMarker | null {
  try {
    return readTapMarker(localStorage.getItem(TAP_MARKER_KEY));
  } catch {
    return null;
  }
}

export function forgetTap(): void {
  try {
    localStorage.removeItem(TAP_MARKER_KEY);
  } catch {
    // nothing to forget
  }
}

const PLATFORM = /^[a-z0-9_]{1,40}$/;

/**
 * The platform a submitted form connects, or null: a form with a hidden `platform` and nothing to
 * type or choose (the connect forms are hidden fields and a button; automations' forms aren't).
 */
export function connectFormPlatform(form: HTMLFormElement): string | null {
  const input = form.querySelector<HTMLInputElement>('input[name="platform"]');
  if (!input || !PLATFORM.test(input.value)) return null;
  if (form.querySelector('input:not([type="hidden"]), textarea, select')) return null;
  return input.value;
}

const askedKey = (attemptId: string) => `waggle:connect-asked:${attemptId}`;

/** "What happened?" shows at most once per try on this device. */
export function wasAsked(attemptId: string): boolean {
  try {
    return localStorage.getItem(askedKey(attemptId)) === "1";
  } catch {
    return false;
  }
}

export function rememberAsked(attemptId: string): void {
  try {
    localStorage.setItem(askedKey(attemptId), "1");
  } catch {
    // shown again next visit at most
  }
}
