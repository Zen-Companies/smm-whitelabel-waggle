import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import type { PlaceDetails, PlacesClient } from "@/lib/places/types";
import type { SocialProvider } from "@/lib/social/types";
import type { Json } from "@/lib/supabase/database.types";
import type { ServiceClient } from "@/lib/supabase/service";
import { checkUrl } from "@/lib/web-read/url-guard";
import { isSocialSite } from "@/lib/web-read/read-site";
import { KB_CONTENT_MAX, KB_TITLE_MAX } from "./limits";
import {
  combineClues,
  googleFacts,
  judge,
  listingQuery,
  looksOnlineOnly,
  type GoogleFactKey,
  type ListingWant,
  type ProfileClues,
} from "./listing-match";

// Know the business faster (board RKnowFaster, approved 10 Dec): at a brand's first connect,
// beside the 30-day read, Waggle looks for its Google listing (Places API, no Google login) and
// notes its website or link in bio for the website reader.
// - Decision 2 (raised to 4 details by the owner, 10 Dec): 1 search + 1 Search again + 4 Place
//   Details per brand, ever, claimed in the row before each call (business_listings.text_searches
//   / details_calls, capped in the DB too). The first search details up to 3 results, so 2–3
//   close ones can be shown to pick from ("Pick yours."), and keeps 1 for Search again.
// - Decision 3: Google's details are shown, not kept as Google data: the card's and the unchecked
//   facts' details sit in `candidates` until the owner checks them (then they're the owner's
//   words in Business info) and are dropped 30 days after the search. The place id is kept once
//   the owner says Yes. Never a Google fact without a Yes.
// - Decision 5: ask only on name + city or the same phone; decision 6: online-only accounts skip.
// Ids only in logs and audit rows (rule 10): never names, addresses or phones.

export const DETAILS_MAX = 4;
/** Details calls one search may spend; the first keeps one back for Search again. */
export const DETAILS_PER_SEARCH = 3;
export const SEARCHES_MAX = 2;
/** Google's details are dropped this long after the search, checked or not (decision 3). */
export const GOOGLE_HOLD_MS = 30 * 24 * 60 * 60 * 1000;
const RECENT_MS = 2 * 24 * 60 * 60 * 1000;

export interface ListingDeps {
  db: ServiceClient;
  /** null: no GOOGLE_PLACES_API_KEY; the Google part is skipped. */
  places: PlacesClient | null;
  social: () => SocialProvider;
  now?: Date;
  shouldContinue?: () => boolean;
}

/** A stored candidate, checked on the way out of the database. */
export const placeSchema = z.object({
  placeId: z.string().max(300),
  name: z.string().max(500),
  address: z.string().max(500).nullable(),
  phone: z.string().max(60).nullable(),
  website: z.string().max(1000).nullable(),
  types: z.array(z.string().max(80)).max(50),
  rating: z.number().nullable(),
  ratingCount: z.number().nullable(),
  dineIn: z.boolean().nullable(),
  takeout: z.boolean().nullable(),
  delivery: z.boolean().nullable(),
  summary: z.string().max(500).nullable(),
  hours: z.array(z.string().max(200)).max(7),
});

export function storedPlaces(json: unknown): PlaceDetails[] {
  const r = z.array(placeSchema).safeParse(json);
  return r.success ? r.data : [];
}

const asJson = (places: PlaceDetails[]) => places as unknown as Json;

/** One more Google call, if the cap allows: false when it doesn't (never call then). */
async function claimCall(
  db: ServiceClient,
  tenantId: string,
  column: "text_searches" | "details_calls",
  max: number,
): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data } = await db
      .from("business_listings")
      .select("text_searches, details_calls")
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (!data) return false;
    const used = data[column];
    if (used >= max) return false;
    const { data: claimed } = await db
      .from("business_listings")
      .update(
        column === "text_searches" ? { text_searches: used + 1 } : { details_calls: used + 1 },
      )
      .eq("tenant_id", tenantId)
      .eq(column, used)
      .select("tenant_id");
    if (claimed?.length) return true;
  }
  return false;
}

async function details(
  deps: ListingDeps,
  tenantId: string,
  placeId: string,
): Promise<PlaceDetails | null> {
  if (!deps.places) return null;
  if (!(await claimCall(deps.db, tenantId, "details_calls", DETAILS_MAX))) return null;
  return deps.places.placeDetails(placeId);
}

type SearchResult = "asking" | "not_found" | "no_calls_left";

/**
 * One search (the first, or Search again): claims the search, then details up to 3 results (the
 * first search keeps one details call back for Search again), so close ones can be offered to
 * pick from. Saves "asking" with the match(es) to show, or "not_found" with Google's details
 * dropped at once.
 */
async function runSearch(
  deps: ListingDeps,
  tenantId: string,
  want: ListingWant,
  query: string,
  now: Date,
): Promise<SearchResult> {
  const { db } = deps;
  if (!deps.places) return "no_calls_left";
  if (!(await claimCall(db, tenantId, "text_searches", SEARCHES_MAX))) return "no_calls_left";
  const { data: used } = await db
    .from("business_listings")
    .select("text_searches, details_calls")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  const firstSearch = (used?.text_searches ?? 1) <= 1;
  const budget = detailsBudget(used?.details_calls ?? 0, firstSearch);
  const ids = (await deps.places.textSearch({ query })).slice(0, budget);
  const seen: PlaceDetails[] = [];
  for (const id of ids) {
    const d = await details(deps, tenantId, id);
    if (d) seen.push(d);
  }
  const result = judge(want, seen);
  const show = result.kind === "one" ? [result.place] : result.kind === "pick" ? result.places : [];
  const state = show.length ? "asking" : "not_found";
  const { error } = await db
    .from("business_listings")
    .update({
      state,
      skip_reason: null,
      candidates: asJson(show),
      google_until: show.length ? new Date(now.getTime() + GOOGLE_HOLD_MS).toISOString() : null,
      updated_at: now.toISOString(),
    })
    .eq("tenant_id", tenantId);
  if (error) throw new Error(`saving the Google search failed: ${error.message}`);
  return state;
}

/**
 * Pure: how many results one search may detail. Up to 3, never past the cap; the first search
 * keeps one back so Search again can still show a listing.
 */
export function detailsBudget(detailsUsed: number, firstSearch: boolean): number {
  const left = DETAILS_MAX - detailsUsed - (firstSearch ? 1 : 0);
  return Math.max(0, Math.min(DETAILS_PER_SEARCH, left));
}

/** The website on the page (bio link), if it's one Waggle may read. */
export function readableWebsite(url: string | null | undefined): string | null {
  if (!url) return null;
  const withScheme = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  const r = checkUrl(withScheme);
  return r.ok && !isSocialSite(r.url.href) ? r.url.href : null;
}

interface CatchUpRow {
  id: string;
  tenant_id: string;
  zernio_account_id: string | null;
  platform: string | null;
  handle: string | null;
}

/** A search still "searching" after this was stopped half-way (the job or the kick was killed). */
export const STALE_SEARCHING_MS = 10 * 60_000;

/**
 * Searches stopped half-way are skipped as failed (staging QA, 10 Dec), as a search that fails
 * is, so the reading screen and Business info stop waiting for "Is this you?". Audited.
 */
export async function skipStaleSearches(db: ServiceClient, now: Date): Promise<number> {
  const { data, error } = await db
    .from("business_listings")
    .update({
      state: "skipped",
      skip_reason: "failed",
      candidates: [],
      google_until: null,
      updated_at: now.toISOString(),
    })
    .eq("state", "searching")
    .lt("updated_at", new Date(now.getTime() - STALE_SEARCHING_MS).toISOString())
    .select("tenant_id");
  if (error) throw new Error(`stale searches update failed: ${error.message}`);
  for (const row of data ?? []) {
    await writeAudit(db, {
      tenantId: row.tenant_id,
      action: "listing_skipped",
      actor: "system",
      details: { reason: "failed", stopped: true },
    });
  }
  return data?.length ?? 0;
}

/**
 * At a first connect (kicked with the read, and swept by the job): one business_listings row per
 * brand, ever, claimed by its insert. Only while onboarding isn't done, so later connects and
 * businesses from before this never search.
 */
export async function findListingsAfterConnect(
  deps: ListingDeps,
  opts: { tenantId?: string; limit?: number } = {},
): Promise<{ started: number }> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  await skipStaleSearches(db, now).catch((err: unknown) =>
    Sentry.captureException(err, { extra: { step: "listing_stale" } }),
  );
  let query = db
    .from("catch_ups")
    .select(
      "id, tenant_id, zernio_account_id, platform, handle, tenants!inner (onboarding_done_at)",
    )
    .is("tenants.onboarding_done_at", null)
    .gte("created_at", new Date(now.getTime() - RECENT_MS).toISOString())
    .order("created_at", { ascending: true })
    .limit(50);
  if (opts.tenantId) query = query.eq("tenant_id", opts.tenantId);
  const { data: found, error } = await query;
  if (error) throw new Error(`catch_ups lookup failed: ${error.message}`);
  // Brands already searched are left out first (staging QA, 10 Dec): before, the oldest few
  // catch-ups, all searched already, filled the batch and newer first connects were missed.
  const tenantIds = [...new Set((found ?? []).map((r) => r.tenant_id))];
  const { data: done, error: doneError } = tenantIds.length
    ? await db.from("business_listings").select("tenant_id").in("tenant_id", tenantIds)
    : { data: [], error: null };
  if (doneError) throw new Error(`business_listings lookup failed: ${doneError.message}`);
  const searched = new Set((done ?? []).map((r) => r.tenant_id));
  const rows = (found ?? []).filter((r) => !searched.has(r.tenant_id));
  let started = 0;
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.tenant_id)) continue;
    seen.add(row.tenant_id);
    if (started >= (opts.limit ?? 3)) break;
    if (deps.shouldContinue && !deps.shouldContinue()) break;
    const { data: claimed } = await db
      .from("business_listings")
      .upsert(
        { tenant_id: row.tenant_id, catch_up_id: row.id },
        { onConflict: "tenant_id", ignoreDuplicates: true },
      )
      .select("tenant_id");
    if (!claimed?.length) continue;
    started += 1;
    try {
      await searchAtConnect(deps, row, now);
    } catch (err) {
      // Once only: the read and the page's facts go on without it.
      Sentry.captureException(err, { extra: { tenantId: row.tenant_id, catchUpId: row.id } });
      await db
        .from("business_listings")
        .update({ state: "skipped", skip_reason: "failed", candidates: [], google_until: null })
        .eq("tenant_id", row.tenant_id)
        .eq("state", "searching");
    }
  }
  return { started };
}

/** Most connected accounts read for one search (the catch-up's own first). */
export const ACCOUNTS_READ_MAX = 6;

interface AccountToRead {
  zernioAccountId: string;
  platform: string;
  username: string | null;
}

/**
 * The brand's accounts to read: the one whose first connect started the search, then any other
 * account it connected before the search ran (every platform, 11 Dec), oldest first.
 */
async function accountsToRead(db: ServiceClient, row: CatchUpRow): Promise<AccountToRead[]> {
  const out: AccountToRead[] = [];
  if (row.zernio_account_id && row.platform) {
    out.push({
      zernioAccountId: row.zernio_account_id,
      platform: row.platform,
      username: row.handle?.replace(/^@/, "") || null,
    });
  }
  const { data } = await db
    .from("social_accounts")
    .select("zernio_account_id, platform, username")
    .eq("tenant_id", row.tenant_id)
    .eq("status", "active")
    .is("released_at", null)
    .order("created_at", { ascending: true })
    .limit(ACCOUNTS_READ_MAX + 1);
  for (const a of data ?? []) {
    if (out.length >= ACCOUNTS_READ_MAX) break;
    if (out.some((o) => o.zernioAccountId === a.zernio_account_id)) continue;
    out.push({
      zernioAccountId: a.zernio_account_id,
      platform: a.platform,
      username: a.username?.replace(/^@/, "") || null,
    });
  }
  return out;
}

/**
 * What one account's profile says, from every read Zernio has for its platform. Each read is
 * on its own: one failing (or the platform having none) leaves the others.
 */
async function readClues(social: SocialProvider, a: AccountToRead): Promise<ProfileClues> {
  const input = { accountId: a.zernioAccountId, platform: a.platform, username: a.username };
  const [profile, category, account] = await Promise.all([
    social.getBusinessProfile(input).catch(() => null),
    social.getAccountCategory(input).catch(() => null),
    social.getAccountProfile(input).catch(() => null),
  ]);
  const text = [profile?.about, category?.bio, category?.description, account?.bio]
    .filter(Boolean)
    .join("\n");
  return {
    name: profile?.name ?? category?.name ?? account?.name ?? null,
    text: text || null,
    phone: profile?.phone ?? account?.phone ?? null,
    // The profile's own link first (the link in bio), then the account's.
    website:
      readableWebsite(profile?.website) ??
      readableWebsite(category?.website) ??
      readableWebsite(account?.website),
    category: category?.category ?? null,
  };
}

async function searchAtConnect(deps: ListingDeps, row: CatchUpRow, now: Date): Promise<void> {
  const { db } = deps;
  const tenantId = row.tenant_id;
  const social = deps.social();
  const [accounts, { data: tenant }] = await Promise.all([
    accountsToRead(db, row),
    db.from("tenants").select("name, name_pending").eq("id", tenantId).single(),
  ]);
  const clues = combineClues(await Promise.all(accounts.map((a) => readClues(social, a))));
  const want: ListingWant = {
    name: (tenant && !tenant.name_pending ? tenant.name : null) ?? clues.name,
    city: clues.city,
    phone: clues.phone,
  };
  // One site: the first account's link in bio first.
  const website = clues.websites[0] ?? null;
  await db
    .from("business_listings")
    .update({
      search_name: want.name?.slice(0, 120) ?? null,
      search_city: want.city?.slice(0, 80) ?? null,
      search_phone: want.phone?.slice(0, 40) ?? null,
      ...(website ? { website_url: website, website_from: "bio", website_state: "pending" } : {}),
      updated_at: now.toISOString(),
    })
    .eq("tenant_id", tenantId);

  const skip = async (reason: "online_only" | "no_query" | "no_google") => {
    await db
      .from("business_listings")
      .update({ state: "skipped", skip_reason: reason, updated_at: now.toISOString() })
      .eq("tenant_id", tenantId);
    await writeAudit(db, {
      tenantId,
      action: "listing_skipped",
      actor: "system",
      details: { catchUpId: row.id, reason },
    });
  };
  if (!deps.places) return skip("no_google");
  if (looksOnlineOnly({ category: clues.category, city: want.city, phone: want.phone })) {
    return skip("online_only");
  }
  const query = listingQuery(want);
  if (!query) return skip("no_query");
  const result = await runSearch(deps, tenantId, want, query, now);
  await writeAudit(db, {
    tenantId,
    action: "listing_searched",
    actor: "system",
    details: { catchUpId: row.id, result, by: want.city ? "name_city" : "name_phone" },
  });
}

// ---- the owner's answers ------------------------------------------------------------------------

export type ListingAnswer =
  { answer: "yes"; placeId: string } | { answer: "not_me" | "none_of_these" | "not_on_google" };

/** The owner's answer to "Is this you?" (or the pick, or Search again's "I'm not on Google"). */
export async function answerListing(
  db: ServiceClient,
  input: { tenantId: string; userId: string; now?: Date } & ListingAnswer,
): Promise<{ ok: true; websiteFromGoogle: boolean } | { ok: false }> {
  const now = input.now ?? new Date();
  const { data: row } = await db
    .from("business_listings")
    .select("state, candidates, website_state")
    .eq("tenant_id", input.tenantId)
    .maybeSingle();
  if (!row) return { ok: false };
  if (input.answer === "yes") {
    const chosen = storedPlaces(row.candidates).find((p) => p.placeId === input.placeId);
    if (row.state !== "asking" || !chosen) return { ok: false };
    const facts = googleFacts(chosen).map((f) => f.key);
    const site = readableWebsite(chosen.website);
    const takeSite = !!site && row.website_state === "none";
    const { data: saved } = await db
      .from("business_listings")
      .update({
        state: "confirmed",
        place_id: chosen.placeId,
        candidates: asJson([chosen]),
        pending_facts: facts,
        answered_at: now.toISOString(),
        answered_by: input.userId,
        ...(takeSite
          ? { website_url: site, website_from: "google", website_state: "pending" }
          : {}),
        updated_at: now.toISOString(),
      })
      .eq("tenant_id", input.tenantId)
      .eq("state", "asking")
      .select("tenant_id");
    if (!saved?.length) return { ok: false };
    await writeAudit(db, {
      tenantId: input.tenantId,
      action: "listing_confirmed",
      actor: input.userId,
      details: { facts, websiteFromGoogle: takeSite },
    });
    return { ok: true, websiteFromGoogle: takeSite };
  }
  // Not me, None of these, I'm not on Google: Google's details go at once.
  const { data: saved } = await db
    .from("business_listings")
    .update({
      state: "not_me",
      candidates: [],
      google_until: null,
      pending_facts: [],
      answered_at: now.toISOString(),
      answered_by: input.userId,
      updated_at: now.toISOString(),
    })
    .eq("tenant_id", input.tenantId)
    .in("state", ["asking", "not_found", "not_me"])
    .select("tenant_id");
  if (!saved?.length) return { ok: false };
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "listing_not_me",
    actor: input.userId,
    details: { via: input.answer },
  });
  return { ok: true, websiteFromGoogle: false };
}

/** Search again's form: room for one more search and one more details call. */
export function canSearchAgain(row: { text_searches: number; details_calls: number }): boolean {
  return row.text_searches < SEARCHES_MAX && row.details_calls < DETAILS_MAX;
}

/** Search again (after Not me), with the name and city the owner typed. */
export async function searchListingAgain(
  deps: ListingDeps,
  input: { tenantId: string; userId: string; name: string; city: string },
): Promise<{ result: SearchResult }> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  const { data: row } = await db
    .from("business_listings")
    .select("state, search_phone, text_searches, details_calls")
    .eq("tenant_id", input.tenantId)
    .maybeSingle();
  if (!row || row.state === "confirmed" || !canSearchAgain(row) || !deps.places) {
    return { result: "no_calls_left" };
  }
  const want: ListingWant = { name: input.name, city: input.city, phone: row.search_phone };
  await db
    .from("business_listings")
    .update({ search_name: input.name, search_city: input.city, updated_at: now.toISOString() })
    .eq("tenant_id", input.tenantId);
  const query = listingQuery(want) ?? input.name;
  let result: SearchResult;
  try {
    result = await runSearch(deps, input.tenantId, want, query, now);
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId: input.tenantId, step: "search_again" } });
    result = "not_found";
    await db
      .from("business_listings")
      .update({ state: "not_found", candidates: [], google_until: null })
      .eq("tenant_id", input.tenantId);
  }
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "listing_searched_again",
    actor: input.userId,
    details: { result },
  });
  return { result };
}

// ---- Business info: Google facts to check -------------------------------------------------------

const KIND_OF: Record<GoogleFactKey, "hours" | "address" | "contact" | "answer"> = {
  hours: "hours",
  address: "address",
  phone: "contact",
  service: "answer",
};

export interface PendingGoogleFact {
  key: GoogleFactKey;
  title: string;
  content: string;
}

/** The Google facts still to check, from the held details (empty once dropped). */
export function pendingGoogleFacts(row: {
  state: string;
  candidates: unknown;
  pending_facts: string[];
}): PendingGoogleFact[] {
  if (row.state !== "confirmed") return [];
  const place = storedPlaces(row.candidates)[0];
  if (!place) return [];
  return googleFacts(place).filter((f) => row.pending_facts.includes(f.key));
}

/**
 * The owner checks a Google fact (Mark as checked, or edits it and saves): it becomes their own
 * business info, checked, and leaves the held list. False when it isn't pending any more.
 */
export async function checkGoogleFact(
  db: ServiceClient,
  input: { tenantId: string; userId: string; key: GoogleFactKey; content?: string; now?: Date },
): Promise<{ kbEntryId: string } | null> {
  const now = input.now ?? new Date();
  const { data: row } = await db
    .from("business_listings")
    .select("state, candidates, pending_facts")
    .eq("tenant_id", input.tenantId)
    .maybeSingle();
  if (!row) return null;
  const fact = pendingGoogleFacts(row).find((f) => f.key === input.key);
  if (!fact) return null;
  // Claim it first so a double tap adds it once.
  const { data: claimed } = await db
    .from("business_listings")
    .update({
      pending_facts: row.pending_facts.filter((k) => k !== input.key),
      updated_at: now.toISOString(),
    })
    .eq("tenant_id", input.tenantId)
    .contains("pending_facts", [input.key])
    .select("tenant_id");
  if (!claimed?.length) return null;
  const content = (input.content?.trim() || fact.content).slice(0, KB_CONTENT_MAX);
  const { data, error } = await db
    .from("kb_entries")
    .insert({
      tenant_id: input.tenantId,
      title: fact.title.slice(0, KB_TITLE_MAX),
      content,
      needs_check: false,
      checked_at: now.toISOString(),
      checked_by: input.userId,
      found_kind: KIND_OF[input.key],
      found_source: "google_listing",
    })
    .select("id")
    .single();
  if (error) {
    // Put it back so the owner can try again.
    await db
      .from("business_listings")
      .update({ pending_facts: row.pending_facts })
      .eq("tenant_id", input.tenantId);
    throw new Error(`saving a Google fact failed: ${error.message}`);
  }
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "found_fact_checked",
    actor: input.userId,
    details: {
      kbEntryId: data.id,
      via: input.content !== undefined ? "edited" : "check_button",
      source: "google_listing",
      fact: input.key,
    },
  });
  return { kbEntryId: data.id };
}

/** The job: Google's details 30 days after the search are dropped, checked or not (decision 3). */
export async function dropOldGoogleDetails(
  db: ServiceClient,
  now: Date = new Date(),
): Promise<{ dropped: number }> {
  const { data, error } = await db
    .from("business_listings")
    .update({
      candidates: [],
      pending_facts: [],
      google_until: null,
      updated_at: now.toISOString(),
    })
    .lt("google_until", now.toISOString())
    .select("tenant_id, state");
  if (error) throw new Error(`dropping Google details failed: ${error.message}`);
  // The website address Google gave goes too (decision 3, staging QA 10 Dec: only the place id
  // may be kept); what was read from the site is the business's own and stays.
  const ids = (data ?? []).map((r) => r.tenant_id);
  if (ids.length) {
    const { error: siteError } = await db
      .from("business_listings")
      .update({ website_url: null, website_from: null })
      .in("tenant_id", ids)
      .eq("website_from", "google")
      .in("website_state", ["done", "failed", "declined", "none"]);
    if (siteError) throw new Error(`dropping Google's website failed: ${siteError.message}`);
  }
  for (const r of data ?? []) {
    await writeAudit(db, {
      tenantId: r.tenant_id,
      action: "listing_details_dropped",
      actor: "system",
      details: { state: r.state },
    });
    // A question nobody answered: it's no longer asked.
    if (r.state === "asking") {
      await db
        .from("business_listings")
        .update({ state: "not_found" })
        .eq("tenant_id", r.tenant_id)
        .eq("state", "asking");
    }
  }
  return { dropped: data?.length ?? 0 };
}
