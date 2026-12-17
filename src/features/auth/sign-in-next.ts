import { isSignupStartPath, isStartCheckoutPath } from "@/lib/checkout-link";
import { safeConfirmNext } from "@/lib/email/confirm-next";

/** Setup step 2 "What's new", exactly (no query): the results email's button lands here. */
const FIRST_POST_NEXT = "/setup/first-post";

/**
 * Where sign-in continues: back to an AI assistant's consent page (MCP, docs/mcp/PLAN.md §4.2)
 * to an invite link (T56), or to an AI assistant's Add photos page when one sent the user here,
 * else Settings. Nothing else is
 * followed (no open redirect).
 */
export function signInNext(next: FormDataEntryValue | null): string {
  if (typeof next !== "string") return "/settings";
  if (/^\/oauth\/consent\?authorization_id=[A-Za-z0-9_-]{1,100}$/.test(next)) return next;
  if (/^\/invite\/[A-Za-z0-9_-]{20,100}$/.test(next)) return next;
  if (/^\/add-photos\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(next))
    return next;
  // HighLevel's upgrade button (25 Nov): /plan?start=solo or start=team starts Checkout.
  if (isStartCheckoutPath(next)) return next;
  // The site's plan card (25 Nov): Google sign-up from /signup?plan=solo lands on setup's first
  // page, which starts Checkout for that plan.
  if (isSignupStartPath(next)) return next;
  // Quiet accounts (4 Dec): the results email's "Write my first post" opens setup step 2.
  if (next === FIRST_POST_NEXT) return next;
  // Your day with Waggle (17 Dec): the emailed day's button opens the same day.
  if (next === "/connect/try") return next;
  // Fix 8 (4 Dec): back from a used or expired one-time link after switching browsers.
  if (next === "/connect") return next;
  // Onboarding fix 1 (4 Dec): a confirm-and-open link's page (an alert's message, Today).
  if (safeConfirmNext(next)) return next;
  return "/settings";
}

/**
 * P0 "sign-up dead end" (1 Dec): someone already signed in who opens /signup or /login goes into
 * the app instead of seeing the empty form again. Production logs showed people from the Facebook
 * app finish Google sign-in in Safari, reach Welcome, then open /signup and /login again and
 * leave. A plan picked on the site (/signup?plan=…) stays with the page, which starts checkout.
 * Null: show the page.
 */
export function signedInAway(pathname: string, params: URLSearchParams): string | null {
  const page = pathname.replace(/\/$/, "");
  if (page === "/signup" && !params.has("plan")) return signInNext(params.get("next"));
  if (page === "/login") return signInNext(params.get("next"));
  return null;
}
