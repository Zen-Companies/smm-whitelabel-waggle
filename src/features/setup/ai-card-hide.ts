// "Set up with your AI" card on Teach Waggle → Business info (board RAiCard, approved 10 Dec):
// ✕ hides it for a day, not for good. Remembered in a cookie per business (this browser only):
// it's the owner's view, not a setting, so no table and no audit row.

/** How long ✕ hides the card: a day. */
export const AI_CARD_HIDE_SECONDS = 24 * 60 * 60;

/** How long "Card hidden. Undo" stays in the card's place. */
export const AI_CARD_UNDO_MS = 6_000;

/** The cookie that hides the card for one business. */
export function aiCardHideCookie(tenantId: string): string {
  return `waggle_ai_card_hidden_${tenantId.replace(/[^a-zA-Z0-9-]/g, "")}`;
}

/** document.cookie strings to hide the card for a day, and to show it again (Undo). */
export function aiCardHideCookieStrings(name: string): { hide: string; show: string } {
  const base = `${name}=; path=/; samesite=lax`;
  return {
    hide: `${name}=1; path=/; max-age=${AI_CARD_HIDE_SECONDS}; samesite=lax`,
    show: `${base}; max-age=0`,
  };
}
