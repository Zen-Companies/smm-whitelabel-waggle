// Onboarding: the reading screen waits for the Google search (owner, 11 Dec: "it should wait for
// the google search"). Pure and client-safe; the server decides (the read's ready_at and the
// listing's state), so a reload never breaks or skips the wait.
// - The search still on its way (searching, waiting for the read's posts, or no row yet right
//   after a first connect): the reading screen holds once the read is done, at most
//   LISTING_WAIT_MS after the read was first seen done.
// - "asking": "Is this you?" shows on the reading screen and holds it (onboarding PA).
// - A search that ends after the wait (LISTING_WAIT_MS past ready_at) never asks: one strong
//   match goes to Business info "to check" (the background path), anything else is not_found.

/** How long the reading screen waits for the Google search after the read is done. */
export const LISTING_WAIT_MS = 20_000;

/** pending: hold the reading screen. asking: "Is this you?" holds it. go: move on. */
export type ListingHold = "pending" | "asking" | "go";

export function listingHold(input: {
  /** business_listings.state; null: no row yet. */
  state: string | null;
  /** Onboarding isn't done: a first connect's search row is on its way. */
  onboardingOpen: boolean;
  /** When the server first saw the read as done (catch_ups.ready_at); null while reading. */
  readyAt: string | null;
  now: Date;
}): ListingHold {
  if (input.state === "asking") return "asking";
  const pending = input.state === null ? input.onboardingOpen : input.state === "searching";
  if (!pending) return "go";
  return searchIsLate(input.readyAt, input.now) ? "go" : "pending";
}

/** The reading screen stopped waiting for the search: its result must not ask any more. */
export function searchIsLate(readyAt: string | null, now: Date): boolean {
  if (!readyAt) return false;
  return now.getTime() - Date.parse(readyAt) >= LISTING_WAIT_MS;
}
