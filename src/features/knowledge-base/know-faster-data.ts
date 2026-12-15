import type { ServiceClient } from "@/lib/supabase/service";
import { isLinkInBio } from "@/lib/web-read/read-site";
import { factList, factWords, googleFacts, kindLine, type GoogleFactKey } from "./listing-match";
import { listingHold, type ListingHold } from "./listing-hold";
import { canSearchAgain, pendingGoogleFacts, storedPlaces } from "./listing-run";

// Know the business faster (board RKnowFaster): what the reading screen shows. "Is this you?"
// (one listing or a pick), Search again's prefill, "Have a website or link in bio?", and "What
// Waggle knows so far": one row per source, filled as each is read. Business info's words for
// each source. Pure parts tested; the loader reads with the service role after the page's check.

/** A Google listing as the card shows it (Google's details, shown live; never logged). */
export interface PlaceCard {
  placeId: string;
  name: string;
  kind: string;
  address: string | null;
  phone: string | null;
  /** weekdayDescriptions, Monday first: the browser picks today's line. */
  hours: string[];
  /** "hours, phone, address and takeout" */
  adds: string;
}

export type KnowSource =
  | "google_listing"
  | "website"
  | "link_in_bio"
  | "instagram_profile"
  | "facebook_page"
  | "post_caption";

export interface KnowRow {
  source: KnowSource;
  /** "Hours, phone, address, takeout" */
  what: string;
  /** "From Google", "From your website" … */
  label: string;
  /** "sunnysidebakery.ph", "linktr.ee/pixelandpine" */
  where: string | null;
  toCheck: number;
}

export interface KnowFasterView {
  ask: { cards: PlaceCard[] } | null;
  /** After Not me: the form's prefill, when one more search is allowed. */
  searchAgain: { name: string; city: string } | null;
  askWebsite: boolean;
  /** The page the question names: "Facebook Page" or "Instagram bio". */
  pageWord: string;
  /** The website being read now: its host. */
  readingWebsite: string | null;
  /** Lane 2: nothing on Google and the owner sells online. */
  noListingLine: boolean;
  rows: KnowRow[];
  /** Other social sites the link in bio listed, skipped ("TikTok and Pinterest"). */
  skippedSocial: string | null;
}

const LABEL: Record<KnowSource, string> = {
  google_listing: "From Google",
  website: "From your website",
  link_in_bio: "From your link in bio",
  instagram_profile: "From your Instagram bio",
  facebook_page: "From your Facebook Page",
  post_caption: "From your posts",
};

/** Business info's chip for a not-checked topic. */
export function sourceLabel(source: string | null, url?: string | null): string | null {
  if (source === "website") return url && isLinkInBio(url) ? LABEL.link_in_bio : LABEL.website;
  return source && source in LABEL ? LABEL[source as KnowSource] : null;
}

/** "your Google listing (Google Maps)", "your link in bio (linktr.ee/pixelandpine)" … */
export function foundOnWords(source: string | null, url?: string | null): string {
  const where = url ? shortUrl(url) : null;
  switch (source) {
    case "google_listing":
      return "your Google listing";
    case "website":
      return url && isLinkInBio(url)
        ? `your link in bio${where ? ` (${where})` : ""}`
        : `your website${where ? ` (${where})` : ""}`;
    case "facebook_page":
      return "your Facebook Page";
    case "instagram_profile":
      return "your Instagram profile";
    case "post_caption":
      return "your posts";
    // Try it first (15 Dec): the owner's own sentence or price list photo.
    case "owner_demo":
      return "what you told Waggle";
    default:
      return "your account";
  }
}

/** "sunnysidebakery.ph", "linktr.ee/pixelandpine": host, plus the path for link-in-bio pages. */
export function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    const path = u.pathname.replace(/\/+$/, "");
    return isLinkInBio(url) && path ? `${host}${path}` : host;
  } catch {
    return url.slice(0, 60);
  }
}

const SOCIAL_NAME: Record<string, string> = {
  "tiktok.com": "TikTok",
  "pinterest.com": "Pinterest",
  "instagram.com": "Instagram",
  "facebook.com": "Facebook",
  "youtube.com": "YouTube",
  "youtu.be": "YouTube",
  "x.com": "X",
  "twitter.com": "X",
  "threads.net": "Threads",
  "linkedin.com": "LinkedIn",
  "snapchat.com": "Snapchat",
  "spotify.com": "Spotify",
};

/** "TikTok and Pinterest" from skipped hosts, or null. */
export function socialNames(hosts: string[]): string | null {
  const names = [
    ...new Set(hosts.map((h) => SOCIAL_NAME[h] ?? (/pinterest/.test(h) ? "Pinterest" : null))),
  ]
    .filter((n): n is string => !!n)
    .slice(0, 4);
  if (!names.length) return null;
  return names.length === 1
    ? names[0]
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "9 prices, delivery area, 3 answers": what a source's found topics hold. Pure. */
export function whatFound(
  rows: { title: string; content: string; found_kind: string | null }[],
): string {
  const prices = rows
    .filter((r) => r.found_kind === "price")
    .reduce((n, r) => n + r.content.split("\n").filter((l) => l.trim()).length, 0);
  const answers = rows.filter((r) => r.found_kind === "answer").length;
  const others = rows
    .filter((r) => r.found_kind !== "price" && r.found_kind !== "answer")
    .map((r) => r.title.toLowerCase());
  const parts = [
    prices ? plural(prices, "price", "prices") : null,
    ...others,
    answers ? plural(answers, "answer", "answers") : null,
  ].filter((p): p is string => !!p);
  if (parts.length === 1 && rows.length === 1 && rows[0].found_kind !== "price") {
    const r = rows[0];
    const quote = r.content.replace(/\s+/g, " ").trim();
    return `${r.title}: “${quote.length > 40 ? `${quote.slice(0, 39).trimEnd()}…` : quote}”`;
  }
  return parts.join(", ");
}

export function toCard(place: ReturnType<typeof storedPlaces>[number]): PlaceCard {
  return {
    placeId: place.placeId,
    name: place.name,
    kind: kindLine(place),
    address: place.address,
    phone: place.phone,
    hours: place.hours,
    adds: factWords(googleFacts(place).map((f) => f.key)),
  };
}

export async function loadKnowFaster(
  db: ServiceClient,
  tenantId: string,
  platform: string | null,
): Promise<KnowFasterView | null> {
  const [{ data: row }, { data: found }] = await Promise.all([
    db
      .from("business_listings")
      .select(
        "state, skip_reason, candidates, pending_facts, search_name, search_city, text_searches, details_calls, website_url, website_state, website_link_in_bio",
      )
      .eq("tenant_id", tenantId)
      .maybeSingle(),
    db
      .from("kb_entries")
      .select("title, content, found_kind, found_source, found_url")
      .eq("tenant_id", tenantId)
      .eq("needs_check", true)
      .order("created_at"),
  ]);
  if (!row) return null;
  const rows: KnowRow[] = [];
  const pending = pendingGoogleFacts(row);
  if (pending.length) {
    rows.push({
      source: "google_listing",
      what: factList(pending.map((f) => f.key as GoogleFactKey)),
      label: LABEL.google_listing,
      where: null,
      toCheck: pending.length,
    });
  }
  const web = (found ?? []).filter((f) => f.found_source === "website");
  if (web.length) {
    const url = row.website_url ?? web[0].found_url;
    const lib = row.website_link_in_bio || (!!url && isLinkInBio(url));
    rows.push({
      source: lib ? "link_in_bio" : "website",
      what: whatFound(web),
      label: lib ? LABEL.link_in_bio : LABEL.website,
      where: url ? shortUrl(url) : null,
      toCheck: web.length,
    });
  }
  for (const source of ["instagram_profile", "facebook_page", "post_caption"] as const) {
    const mine = (found ?? []).filter((f) => f.found_source === source);
    if (mine.length) {
      rows.push({
        source,
        what: whatFound(mine),
        label: LABEL[source],
        where: null,
        toCheck: mine.length,
      });
    }
  }

  let skippedSocial: string | null = null;
  if (row.website_state === "done" && row.website_link_in_bio) {
    const { data: audit } = await db
      .from("audit_log")
      .select("details")
      .eq("tenant_id", tenantId)
      .eq("action", "website_read")
      .order("created_at", { ascending: false })
      .limit(1);
    const hosts = (audit?.[0]?.details as { skippedSocial?: unknown } | null)?.skippedSocial;
    skippedSocial = Array.isArray(hosts)
      ? socialNames(hosts.filter((h): h is string => typeof h === "string"))
      : null;
  }

  const googleDone = ["skipped", "not_found", "not_me"].includes(row.state);
  const cards = row.state === "asking" ? storedPlaces(row.candidates).map(toCard) : [];
  return {
    ask: cards.length ? { cards } : null,
    searchAgain:
      row.state !== "confirmed" && canSearchAgain(row)
        ? { name: row.search_name ?? "", city: row.search_city ?? "" }
        : null,
    askWebsite: googleDone && row.website_state === "none",
    pageWord: platform === "facebook" ? "Facebook Page" : "Instagram bio",
    readingWebsite:
      (row.website_state === "pending" || row.website_state === "reading") && row.website_url
        ? shortUrl(row.website_url)
        : null,
    noListingLine:
      (row.state === "not_found" || row.skip_reason === "online_only") && !!row.website_url,
    rows,
    skippedSocial,
  };
}

/**
 * Onboarding P1 (11 Dec): a short mark of where the Google listing and the website stand, sent
 * with the reading screen's 2-second poll, so the page fetches the questions again as soon as one
 * of them moves (not on the 10-second reload). It carries the hold too (the reading screen waits
 * for the Google search, 11 Dec), so the page is fetched again the moment the wait ends.
 *
 * `hold` (listing-hold.ts): whether the reading screen, once the read is done, waits for the
 * search. The page's render and the poll both use this, from the same server state (the read's
 * ready_at and the listing), so a reload picks the same screen as the poll.
 */
export async function loadReadingHold(
  db: ServiceClient,
  tenantId: string,
  readyAt: string | null,
  now: Date = new Date(),
): Promise<{ knowStamp: string | null; hold: ListingHold }> {
  const [{ data, error }, { data: tenant, error: tenantError }] = await Promise.all([
    db
      .from("business_listings")
      .select("state, website_state, text_searches")
      .eq("tenant_id", tenantId)
      .maybeSingle(),
    db.from("tenants").select("onboarding_done_at").eq("id", tenantId).single(),
  ]);
  if (error) throw new Error(`business_listings stamp lookup failed: ${error.message}`);
  if (tenantError) throw new Error(`tenants onboarding lookup failed: ${tenantError.message}`);
  const hold = listingHold({
    state: data?.state ?? null,
    onboardingOpen: !tenant.onboarding_done_at,
    readyAt,
    now,
  });
  return {
    knowStamp: data ? `${data.state}:${data.website_state}:${data.text_searches}:${hold}` : hold,
    hold,
  };
}
