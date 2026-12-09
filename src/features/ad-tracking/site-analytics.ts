// Google Analytics on sign-up (30 Nov, Jason: about 6 in 10 people who tap "Start" on gowaggle.ai
// leave the sign-up page, and nothing in the app could say where). The app reports into the same
// Analytics web stream as gowaggle.ai, so one visitor is one visitor from the ad to the account
// (the _ga cookie sits on .gowaggle.ai). Loaded only on sign-up, sign-in and /welcome; never on
// pages with customer messages. Same rules as the ad tags: the live host only (elsewhere after
// ?pixels=on), never with Global Privacy Control or the "Your privacy choices" opt-out.
// Pure helpers only; the browser part is site-analytics-tag.tsx.

/** gowaggle.ai's own web stream (Analytics property "Waggle", 564412562). Public by design. */
export const GA_MEASUREMENT_ID = "G-MZ3Q11B5Y2";

/**
 * Everything the app sends. `sign_up` is Analytics' own recommended event (with `method`).
 * - signup_form_start: the first tap into a sign-up field.
 * - signup_blocked: the browser or the form stopped a submit (`field`, `reason`).
 * - signup_submit / login_submit: the form was sent to the server.
 * - signup_error / login_error: the server said no (`error_type`, never the message).
 * - google_click: "Sign up with Google" / "Continue with Google" (`form`).
 * - inapp_browser: the page opened inside an app's browser (`app`, `level`, `where`).
 * - inapp_switch: the automatic hand-off to Safari or Chrome was tried (`stayed`: still here).
 * - sign_up: a new owner's first look at /welcome (`method`: email or google).
 */
export type SiteEvent =
  | "signup_form_start"
  | "signup_blocked"
  | "signup_submit"
  | "signup_error"
  | "login_submit"
  | "login_error"
  | "google_click"
  | "inapp_browser"
  | "inapp_switch"
  | "sign_up";

/** Plain values only: no emails, names, messages or ids. */
export type SiteEventParams = Record<string, string>;

const KEPT_PARAMS = new Set(["plan", "start", "ref", "all", "error"]);
const SAFE_VALUE = /^[\w.-]{1,64}$/;

/**
 * Pure: the address Analytics is given: the page's path plus only plain parameters (the plan,
 * a friend's code, a sign-in link's error word, utm_*). Never `next`, codes or tokens. Null when
 * `href` isn't a web address.
 */
export function analyticsPageUrl(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const kept = new URLSearchParams();
  for (const [k, v] of url.searchParams) {
    if ((KEPT_PARAMS.has(k) || k.startsWith("utm_")) && SAFE_VALUE.test(v)) kept.append(k, v);
  }
  const q = kept.toString();
  return `${url.origin}${url.pathname}${q ? `?${q}` : ""}`;
}

/**
 * Pure: a sign-up or sign-in error as a word for Analytics, so the message itself (which can
 * echo what was typed) never leaves the app.
 */
export function authErrorType(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("passwords don't match")) return "password_mismatch";
  if (m.includes("at least")) return "password_short";
  if (m.includes("valid email")) return "email_invalid";
  if (m.includes("already registered") || m.includes("already been registered")) {
    return "email_taken";
  }
  if (m.includes("wrong email or password")) return "wrong_password";
  if (m.includes("rate limit") || m.includes("too many")) return "rate_limited";
  if (m.includes("enter your name") || m.includes("under 100")) return "name";
  if (m.includes("password")) return "password_rejected";
  return "other";
}
