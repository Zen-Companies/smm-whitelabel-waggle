// Where the phone step (/phone, "Where should we text you?") goes on (onboarding audit, 10 Dec).
// Pure, tested; client-safe.

/** Setup's first page: where a new sign-up goes when nothing else applies. */
export const PHONE_DEFAULT_NEXT = "/connect";

/**
 * Pages that open without a business and without sending the owner on again: Connect, invites, an
 * AI's pages, and managing organizations. Setup itself, the plan and the app's pages would redirect
 * to Connect from inside the page.
 */
const NO_BUSINESS_PAGES = ["/connect", "/invite", "/oauth", "/add-photos", "/orgs", "/requests"];

const under = (path: string, base: string) =>
  path === base || path.startsWith(`${base}/`) || path.startsWith(`${base}?`);

/**
 * Pure: the page after the phone step. Only our own paths (no `//host`, never /phone again), else
 * Connect. Without a business yet (an organization is made at sign-up; its first business only at
 * the first connect), an app page (Settings, Today, Inbox…) can't open, so Connect instead of
 * a page that would bounce there: a Google sign-up's next was /settings, and after the phone step
 * that page crashed on staging ("Something went wrong").
 */
export function phoneNext(raw: unknown, hasBusiness: boolean): string {
  const next = typeof raw === "string" ? raw : "";
  const safe =
    /^\/(?!\/)[\w\-/?=&.%]*$/.test(next) && !under(next, "/phone") ? next : PHONE_DEFAULT_NEXT;
  if (hasBusiness) return safe;
  return NO_BUSINESS_PAGES.some((p) => under(safe, p)) ? safe : PHONE_DEFAULT_NEXT;
}
