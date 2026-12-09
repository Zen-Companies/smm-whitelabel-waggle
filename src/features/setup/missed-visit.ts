// Free is back (board "The whole Free flow", 1 Dec): a Free Owner sees "What's waiting" once per
// browser session (SESSION cookie, no expiry) before the app; LAST_VISIT keeps when they last saw
// it, for "since your last visit". Plain cookies the page sets itself; nothing secret in them.

export const MISSED_SESSION_COOKIE = "waggle_missed_session";
export const LAST_VISIT_COOKIE = "waggle_missed_last";

/** Pure: which page loads open "What's waiting" first (the app's front doors, no deep links). */
export function opensMissedFirst(path: string): boolean {
  const url = new URL(path || "/", "http://waggle.local");
  if (url.search) return false;
  return ["/", "/today", "/inbox", "/settings"].includes(url.pathname.replace(/\/$/, "") || "/");
}

/**
 * Pure: no dashboard for Free (board "The Free flow, screen by screen", 12, approved 2 Dec). Where
 * a Free Owner's app page goes instead, every time: Your plan → the plan picker (its query kept,
 * e.g. ?start=solo); Settings → Account stays (number, password, delete); everything else →
 * "What's waiting". Staff pages (/admin) always open. Null: the page opens.
 */
export function freeGate(path: string, opts: { freeApp?: boolean } = {}): string | null {
  const url = new URL(path || "/", "http://waggle.local");
  const p = url.pathname.replace(/\/$/, "") || "/";
  // Combined onboarding, part 4 (decision 2, approved 5 Dec; QUIET_PATH_ENABLED): Free owners get
  // the dashboard with its tabs, Today being Walter's Free home. Only Your plan still opens the
  // plan picker (Free's plan page).
  if (opts.freeApp) return p === "/plan" ? `/connect-more${url.search}` : null;
  if (p === "/settings/account" || p.startsWith("/settings/account/")) return null;
  // Staff pages (3 Dec): a staff member's own organization can be on Free; each Staff page checks
  // the staff role itself, so they always open.
  if (p === "/admin" || p.startsWith("/admin/")) return null;
  if (p === "/plan") return `/connect-more${url.search}`;
  return "/catch-up";
}
