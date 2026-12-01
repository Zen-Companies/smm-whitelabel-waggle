import { parseStartParam } from "@/lib/checkout-link";

// Before the card: /plan only (decided 1 Dec). A card-first Owner without a free month sees one
// clean offer page, /plan; every other dashboard and setup page (right after sign-up too) sends
// them there. No tour, no example Inbox: the "show" belongs on the website and ads. Pure, tested.

export const OFFER_PATH = "/plan";

/** Where a page goes before the card: the offer, or a redirect to it. */
export type PreCardRoute = { kind: "offer" } | { kind: "redirect"; to: string };

/** Pure: `?pick=team` when the address picked Team (start=team or pick=team), else nothing. */
export function pickQuery(params: URLSearchParams): string {
  return parseStartParam(params.get("start") ?? params.get("pick")) === "team" ? "?pick=team" : "";
}

/** Pure: what a card-first Owner without a free month sees on `path` (with its query). */
export function preCardRoute(path: string): PreCardRoute {
  const url = new URL(path || "/", "http://waggle.local");
  if (url.pathname === OFFER_PATH) return { kind: "offer" };
  return { kind: "redirect", to: `${OFFER_PATH}${pickQuery(url.searchParams)}` };
}

/** Pure: who is sent to the offer: the Owner of a card-first organization not started. */
export function seesPreCard(input: {
  access: { open: true } | { open: false; reason: string };
  isOwner: boolean;
}): boolean {
  return !input.access.open && input.access.reason === "start" && input.isOwner;
}
