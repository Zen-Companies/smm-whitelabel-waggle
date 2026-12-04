// Onboarding fix 1 (4 Dec): where a confirm-and-open link may land. Pure and client-safe (no
// node:crypto): sign-in's own `next` check uses it too. Exact app paths only, never a full URL,
// so a link can't send anyone off Waggle (no open redirect).

/** How long a confirm-and-open link works. */
export const CONFIRM_LINK_TTL_MS = 14 * 24 * 60 * 60_000;

const EXACT = new Set(["/setup/first-post", "/inbox", "/today", "/contacts/ad-leads"]);
const ITEM = /^\/inbox\/items\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The page to open after confirming, when it's one Waggle links to; else null. */
export function safeConfirmNext(next: unknown): string | null {
  if (typeof next !== "string") return null;
  if (EXACT.has(next) || ITEM.test(next)) return next;
  return null;
}

/** The link in an email: confirms the address, then opens `next` (through sign-in if needed). */
export function confirmOpenUrl(appUrl: string, token: string, next: string): string {
  const base = appUrl.replace(/\/$/, "");
  const page = safeConfirmNext(next) ?? "/today";
  return `${base}/auth/email-confirmed/open?token=${encodeURIComponent(token)}&next=${encodeURIComponent(page)}`;
}
