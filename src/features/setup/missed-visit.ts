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
