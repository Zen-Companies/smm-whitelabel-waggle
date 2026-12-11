import { looksGenericName } from "./listing-captions";
import { cityMatches, nameMatches, phoneMatches, type ListingWant } from "./listing-match";

// Know the business faster, one more try (owner, 11 Dec). Pure rules; the run is in
// listing-run.ts (retryListingsWithNewInfo).
// - A first try that ended skipped (no_query, online_only) or not_found tries ONE more time, on
//   its own, when new information shows up within 14 days: a city or phone in a profile or bio,
//   a business name or a city in the posts (another platform connected counts through its
//   profile and posts).
// - Inside the call cap (2 searches + 4 details per business, ever).
// - Background only: no "Is this you?". One strong match (name and city, or the phone) adds its
//   facts to Business info "to check"; anything weaker adds nothing.

/** How long after the first try new information still starts the one retry. */
export const RETRY_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
/** How often one business is looked at for new information (profile reads, no Google call). */
export const RETRY_CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

export type RetryReason = "city" | "phone" | "name";

export interface RetryRow {
  state: string;
  skip_reason: string | null;
  created_at: string;
  retried_at: string | null;
  retry_checked_at: string | null;
  text_searches: number;
  details_calls: number;
}

/** Pure: whether a listing may look for new information now. */
export function retryEligible(
  row: RetryRow,
  now: Date,
  caps: { searches: number; details: number },
): boolean {
  const ended =
    row.state === "not_found" ||
    (row.state === "skipped" &&
      (row.skip_reason === "no_query" || row.skip_reason === "online_only"));
  if (!ended || row.retried_at) return false;
  if (Date.parse(row.created_at) < now.getTime() - RETRY_WINDOW_MS) return false;
  if (row.text_searches >= caps.searches || row.details_calls >= caps.details) return false;
  return (
    !row.retry_checked_at ||
    Date.parse(row.retry_checked_at) <= now.getTime() - RETRY_CHECK_EVERY_MS
  );
}

/**
 * Pure: what is new since the first try, or nothing. Only a search that can be a strong match
 * counts: a real name and a city or phone (a name alone is never retried). A city or phone the
 * first try didn't have (or a different one), or a real name where it had a generic one or a
 * different one.
 */
export function retryReasons(
  before: ListingWant,
  now: ListingWant,
  handle: string | null = null,
): RetryReason[] {
  if (!now.name || looksGenericName(now.name, handle)) return [];
  if (!now.city && !now.phone) return [];
  const out: RetryReason[] = [];
  if (now.city && !(before.city && cityMatches(before.city, now.city))) out.push("city");
  if (now.phone && !phoneMatches(before.phone, now.phone)) out.push("phone");
  if (
    !before.name ||
    looksGenericName(before.name, handle) ||
    !nameMatches(before.name, now.name)
  ) {
    out.push("name");
  }
  return out;
}
