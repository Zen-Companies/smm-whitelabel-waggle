import { searchedAlready } from "./listing-searched";
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import type { PlaceDetails, PlacesClient } from "@/lib/places/types";
import type { SocialProvider } from "@/lib/social/types";
import type { Json } from "@/lib/supabase/database.types";
import type { ServiceClient } from "@/lib/supabase/service";
import { checkUrl } from "@/lib/web-read/url-guard";
import { isSocialSite } from "@/lib/web-read/read-site";
import type { Mailer } from "@/lib/email/mailer";
import { KB_CONTENT_MAX, KB_TITLE_MAX } from "./limits";
import { alertPlacesTrouble } from "./listing-alert";
import { biasAudit, biasForSearch, pickSearchBias, type SearchBias } from "./listing-bias";
import { cityFromCaptions, looksGenericName, nameFromTexts } from "./listing-captions";
import { searchIsLate } from "./listing-hold";
import { retryEligible, retryReasons, type RetryRow } from "./listing-retry";
import {
  combineClues,
  googleFacts,
  judge,
  judgeNameOnly,
  listingQuery,
  looksCreator,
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
// - No bio (11 Dec, Instagram with Instagram Login, TikTok, YouTube…): with no city or phone from
//   the profiles, the search waits for the 30-day read to have the posts, then takes the city from
//   the captions (listing-captions.ts) or searches the name alone, biased to the owner's area
//   (listing-bias.ts), and asks only when exactly one listing is a strong name match.
// Ids only in logs and audit rows (rule 10): never names, addresses, phones or caption text.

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
  /** Staff alerts on a Google key, quota or daily-cap error (defaults: getMailer, env). */
  mailer?: Mailer;
  operatorEmail?: string;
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
  businessStatus: z.enum(["OPERATIONAL", "CLOSED_TEMPORARILY", "CLOSED_PERMANENTLY"]).nullish(),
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

type SearchResult = "asking" | "not_found" | "no_calls_left" | "found";

interface SearchOptions {
  /** Name-only (no city or phone): judged by judgeNameOnly, never a list to pick from. */
  nameOnly?: boolean;
  bias?: SearchBias | null;
  /**
   * The one retry in the background (11 Dec): no question to the owner. One strong match is
   * held as Google facts to check in Business info; anything else is not_found.
   */
  background?: boolean;
  /**
   * At a first connect (owner, 11 Dec): whether the reading screen already stopped waiting for
   * this search (searchIsLate). Then the result is kept as the background retry keeps it: no
   * "Is this you?" the owner would never see.
   */
  late?: () => Promise<boolean>;
}

/**
 * The background path's save (#200, and a first search that ends too late to ask): one strong
 * match is held as Google facts to check in Business info (state confirmed with no answer and no
 * place id, "From Google"); nothing strong is not_found with Google's details dropped at once.
 */
function heldAsFacts(place: PlaceDetails | null, now: Date) {
  return {
    state: place ? ("confirmed" as const) : ("not_found" as const),
    skip_reason: null,
    candidates: asJson(place ? [place] : []),
    pending_facts: place ? googleFacts(place).map((f) => f.key) : [],
    google_until: place ? new Date(now.getTime() + GOOGLE_HOLD_MS).toISOString() : null,
    updated_at: now.toISOString(),
  };
}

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
  opts: SearchOptions = {},
): Promise<{ result: SearchResult; plausible?: number; late?: boolean }> {
  const { db } = deps;
  if (!deps.places) return { result: "no_calls_left" };
  if (!(await claimCall(db, tenantId, "text_searches", SEARCHES_MAX))) {
    return { result: "no_calls_left" };
  }
  const { data: used } = await db
    .from("business_listings")
    .select("text_searches, details_calls")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  // The background retry keeps nothing back: Search again is only offered during setup.
  const firstSearch = !opts.background && (used?.text_searches ?? 1) <= 1;
  const budget = detailsBudget(used?.details_calls ?? 0, firstSearch);
  const ids = (
    await deps.places.textSearch({
      query,
      ...(opts.bias?.regionCode ? { regionCode: opts.bias.regionCode } : {}),
      ...(opts.bias?.locationBias ? { locationBias: opts.bias.locationBias } : {}),
    })
  ).slice(0, budget);
  const seen: PlaceDetails[] = [];
  for (const id of ids) {
    const d = await details(deps, tenantId, id);
    if (d) seen.push(d);
  }
  let show: PlaceDetails[];
  let plausible: number | undefined;
  if (opts.background) {
    const r = judge(want, seen);
    const place = r.kind === "one" ? r.place : null;
    const { error } = await db
      .from("business_listings")
      .update(heldAsFacts(place, now))
      .eq("tenant_id", tenantId);
    if (error) throw new Error(`saving the Google retry failed: ${error.message}`);
    return { result: place ? "found" : "not_found" };
  }
  if (opts.nameOnly && want.name) {
    const r = judgeNameOnly(want.name, seen);
    show = r.kind === "one" ? [r.place] : [];
    plausible = r.plausible;
  } else {
    const r = judge(want, seen);
    show = r.kind === "one" ? [r.place] : r.kind === "pick" ? r.places : [];
  }
  if (opts.late && (await opts.late())) {
    // Too late to ask (the owner has moved on): a single strong match only, to check.
    const place = show.length === 1 ? show[0] : null;
    const { error } = await db
      .from("business_listings")
      .update(heldAsFacts(place, now))
      .eq("tenant_id", tenantId);
    if (error) throw new Error(`saving the late Google search failed: ${error.message}`);
    return { result: place ? "found" : "not_found", plausible, late: true };
  }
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
  return { result: state, plausible };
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
  /** The read listed the account's own posts (Quiet accounts) or finished reading. */
  postsReady: boolean;
}

/** A search still "searching" after this was stopped half-way (the job or the kick was killed). */
export const STALE_SEARCHING_MS = 10 * 60_000;
/**
 * A search waiting for the read's posts goes on without them after this (11 Dec): the captions
 * are fetched anyway, so a slow or failed read never leaves "Is this you?" waiting for ever.
 */
export const POSTS_WAIT_MAX_MS = 15 * 60_000;

/**
 * Searches stopped half-way are skipped as failed (staging QA, 10 Dec), as a search that fails
 * is, so the reading screen and Business info stop waiting for "Is this you?". Audited. One
 * waiting for the read's posts isn't stopped: it has its own limit (POSTS_WAIT_MAX_MS).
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
    .is("waiting_posts_since", null)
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

const CATCH_UP_COLUMNS =
  "id, tenant_id, zernio_account_id, platform, handle, own_posts_checked_at, read_at";

interface CatchUpDbRow {
  id: string;
  tenant_id: string;
  zernio_account_id: string | null;
  platform: string | null;
  handle: string | null;
  own_posts_checked_at: string | null;
  read_at: string | null;
}

const toCatchUpRow = (r: CatchUpDbRow): CatchUpRow => ({
  id: r.id,
  tenant_id: r.tenant_id,
  zernio_account_id: r.zernio_account_id,
  platform: r.platform,
  handle: r.handle,
  postsReady: !!r.own_posts_checked_at || !!r.read_at,
});

/**
 * Fails the search once (the read and the page's facts go on without it). A Google key, quota or
 * daily-cap error also tells staff, once per kind per day.
 */
async function failSearch(deps: ListingDeps, row: CatchUpRow, err: unknown): Promise<void> {
  const { db } = deps;
  Sentry.captureException(err, { extra: { tenantId: row.tenant_id, catchUpId: row.id } });
  await alertPlacesTrouble(deps, err);
  await db
    .from("business_listings")
    .update({
      state: "skipped",
      skip_reason: "failed",
      candidates: [],
      google_until: null,
      waiting_posts_since: null,
    })
    .eq("tenant_id", row.tenant_id)
    .eq("state", "searching");
}

/**
 * At a first connect (kicked with the read, and swept by the job): one business_listings row per
 * brand, ever, claimed by its insert. Only while onboarding isn't done, so later connects and
 * businesses from before this never search. Searches waiting for the read's posts (no bio, 11 Dec)
 * go first once the posts are in: the owner is on the reading screen.
 */
export async function findListingsAfterConnect(
  deps: ListingDeps,
  opts: { tenantId?: string; limit?: number } = {},
): Promise<{ started: number }> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  const limit = opts.limit ?? 3;
  await skipStaleSearches(db, now).catch((err: unknown) =>
    Sentry.captureException(err, { extra: { step: "listing_stale" } }),
  );
  let started = await resumeWaitingSearches(deps, now, opts.tenantId, limit);

  let query = db
    .from("catch_ups")
    .select(`${CATCH_UP_COLUMNS}, tenants!inner (onboarding_done_at)`)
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
    ? await db
        .from("business_listings")
        .select("tenant_id, catch_up_id, text_searches, answered_at")
        .in("tenant_id", tenantIds)
    : { data: [], error: null };
  if (doneError) throw new Error(`business_listings lookup failed: ${doneError.message}`);
  // A row made before connect only for a website (Try it first) still gets its Google search.
  const searched = new Set((done ?? []).filter(searchedAlready).map((r) => r.tenant_id));
  const rows = (found ?? []).filter((r) => !searched.has(r.tenant_id));
  const seen = new Set<string>();
  for (const found of rows) {
    if (seen.has(found.tenant_id)) continue;
    seen.add(found.tenant_id);
    if (started >= limit) break;
    if (deps.shouldContinue && !deps.shouldContinue()) break;
    const row = toCatchUpRow(found);
    const { data: claimed } = await db
      .from("business_listings")
      .upsert(
        { tenant_id: row.tenant_id, catch_up_id: row.id },
        { onConflict: "tenant_id", ignoreDuplicates: true },
      )
      .select("tenant_id");
    // Or the website-only row from Try it first (review fix 7), claimed the same way: once.
    const took = claimed?.length
      ? claimed
      : (
          await db
            .from("business_listings")
            .update({ catch_up_id: row.id, state: "searching", updated_at: now.toISOString() })
            .eq("tenant_id", row.tenant_id)
            .is("catch_up_id", null)
            .eq("text_searches", 0)
            .is("answered_at", null)
            .select("tenant_id")
        ).data;
    if (!took?.length) continue;
    started += 1;
    try {
      await searchAtConnect(deps, row, now);
    } catch (err) {
      await failSearch(deps, row, err);
    }
  }
  return { started };
}

/**
 * Searches waiting for the read's posts (11 Dec): taken once the read has listed the posts, or
 * after POSTS_WAIT_MAX_MS whatever happened. Claimed by clearing waiting_posts_since, so two runs
 * never search twice.
 */
async function resumeWaitingSearches(
  deps: ListingDeps,
  now: Date,
  tenantId: string | undefined,
  limit: number,
): Promise<number> {
  const { db } = deps;
  let query = db
    .from("business_listings")
    .select("tenant_id, catch_up_id, waiting_posts_since")
    .eq("state", "searching")
    .not("waiting_posts_since", "is", null)
    .order("waiting_posts_since", { ascending: true })
    .limit(20);
  if (tenantId) query = query.eq("tenant_id", tenantId);
  const { data: waiting, error } = await query;
  if (error) throw new Error(`waiting searches lookup failed: ${error.message}`);
  if (!waiting?.length) return 0;
  const ids = waiting.flatMap((w) => (w.catch_up_id ? [w.catch_up_id] : []));
  const { data: reads, error: readsError } = ids.length
    ? await db.from("catch_ups").select(CATCH_UP_COLUMNS).in("id", ids)
    : { data: [], error: null };
  if (readsError) throw new Error(`catch_ups lookup failed: ${readsError.message}`);
  let started = 0;
  for (const w of waiting) {
    if (started >= limit) break;
    if (deps.shouldContinue && !deps.shouldContinue()) break;
    const read = (reads ?? []).find((r) => r.id === w.catch_up_id);
    const waitedOut = Date.parse(w.waiting_posts_since!) < now.getTime() - POSTS_WAIT_MAX_MS;
    const row: CatchUpRow = read
      ? toCatchUpRow(read)
      : {
          id: w.catch_up_id ?? "",
          tenant_id: w.tenant_id,
          zernio_account_id: null,
          platform: null,
          handle: null,
          postsReady: true,
        };
    if (!row.postsReady && !waitedOut) continue;
    const { data: claimed } = await db
      .from("business_listings")
      .update({ waiting_posts_since: null, updated_at: now.toISOString() })
      .eq("tenant_id", w.tenant_id)
      .eq("state", "searching")
      .eq("waiting_posts_since", w.waiting_posts_since!)
      .select("tenant_id");
    if (!claimed?.length) continue;
    started += 1;
    try {
      await searchAtConnect(deps, { ...row, postsReady: true }, now);
    } catch (err) {
      await failSearch(deps, row, err);
    }
  }
  return started;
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

/** Captions read for one search at most (newest first), each cut to this length. */
export const CAPTIONS_MAX = 100;
const CAPTION_CHARS = 2_000;

/**
 * The account's post captions, newest first: its own posts as the read lists them (Zernio's
 * account posts, through SocialProvider) and the captions kept on the comments the read pulled.
 * Never logged; a failing list leaves the stored ones.
 */
async function readCaptions(deps: ListingDeps, row: CatchUpRow): Promise<string[]> {
  const out: string[] = [];
  if (row.zernio_account_id) {
    try {
      const listed = await deps
        .social()
        .listAccountPosts({ accountId: row.zernio_account_id, limit: CAPTIONS_MAX });
      for (const p of listed.posts) if (p.message) out.push(p.message);
    } catch (err) {
      Sentry.captureException(err, {
        extra: { tenantId: row.tenant_id, catchUpId: row.id, step: "listing_captions" },
      });
    }
  }
  if (row.id) {
    const { data } = await deps.db
      .from("inbound_items")
      .select("post_caption")
      .eq("catch_up_id", row.id)
      .not("post_caption", "is", null)
      .order("received_at", { ascending: false })
      .limit(300);
    for (const i of data ?? []) if (i.post_caption) out.push(i.post_caption);
  }
  return [...new Set(out.map((c) => c.slice(0, CAPTION_CHARS)))].slice(0, CAPTIONS_MAX);
}

const clientTimezone = z.object({ timezone: z.string().max(64).nullish() }).passthrough();

/**
 * Where the owner is, for a name-only search: their phone country (user_contact) and the time
 * zone of the device they connected from (connect_attempts.client), newest connect first.
 */
async function ownerArea(db: ServiceClient, tenantId: string): Promise<SearchBias> {
  const { data: attempt } = await db
    .from("connect_attempts")
    .select("user_id, client")
    .eq("tenant_id", tenantId)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  let userId = attempt?.user_id ?? null;
  if (!userId) {
    const { data: owner } = await db
      .from("tenant_members")
      .select("user_id")
      .eq("tenant_id", tenantId)
      .eq("role", "owner")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    userId = owner?.user_id ?? null;
  }
  const { data: contact } = userId
    ? await db.from("user_contact").select("country, phone").eq("user_id", userId).maybeSingle()
    : { data: null };
  const client = clientTimezone.safeParse(attempt?.client ?? {});
  return pickSearchBias({
    phoneCountry: contact?.country ?? null,
    phone: contact?.phone ?? null,
    timezone: client.success ? (client.data.timezone ?? null) : null,
  });
}

type SkipReason = "online_only" | "no_query" | "no_google";

async function searchAtConnect(deps: ListingDeps, row: CatchUpRow, now: Date): Promise<void> {
  const { db } = deps;
  const tenantId = row.tenant_id;
  const social = deps.social();
  const [accounts, { data: tenant }] = await Promise.all([
    accountsToRead(db, row),
    db.from("tenants").select("name, name_pending").eq("id", tenantId).single(),
  ]);
  const sources = await Promise.all(accounts.map((a) => readClues(social, a)));
  const clues = combineClues(sources);
  const profileTexts = sources.map((s) => s.text);
  const handle = row.handle?.replace(/^@/, "") ?? null;
  let name = (tenant && !tenant.name_pending ? tenant.name : null) ?? clues.name;
  let nameFrom: "profile" | "profile_text" | "captions" = "profile";
  // A generic display name ("Test Page", the handle): the name the bio states instead (11 Dec).
  if (looksGenericName(name, handle)) {
    const better = nameFromTexts(profileTexts);
    if (better) {
      name = better;
      nameFrom = "profile_text";
    }
  }
  const want: ListingWant = { name, city: clues.city, phone: clues.phone };
  // One site: the first account's link in bio first.
  const website = clues.websites[0] ?? null;
  const saveWant = () =>
    db
      .from("business_listings")
      .update({
        search_name: want.name?.slice(0, 120) ?? null,
        search_city: want.city?.slice(0, 80) ?? null,
        search_phone: want.phone?.slice(0, 40) ?? null,
        updated_at: now.toISOString(),
      })
      .eq("tenant_id", tenantId);
  await saveWant();
  // The bio's site, unless the owner already typed theirs (Try it first's "Read my website").
  if (website) {
    await db
      .from("business_listings")
      .update({ website_url: website, website_from: "bio", website_state: "pending" })
      .eq("tenant_id", tenantId)
      .or("website_from.is.null,website_from.neq.owner");
  }

  const skip = async (reason: SkipReason, extra: Record<string, Json> = {}) => {
    await db
      .from("business_listings")
      .update({
        state: "skipped",
        skip_reason: reason,
        waiting_posts_since: null,
        updated_at: now.toISOString(),
      })
      .eq("tenant_id", tenantId);
    await writeAudit(db, {
      tenantId,
      action: "listing_skipped",
      actor: "system",
      details: { catchUpId: row.id, reason, ...extra },
    });
  };
  if (!deps.places) return skip("no_google");
  if (looksCreator(clues.category)) return skip("online_only");

  let by: "name_city" | "name_phone" | "name_only" = want.city ? "name_city" : "name_phone";
  let cityFrom: "profile" | "caption_text" | "hashtag" = "profile";
  let area: SearchBias | null = null;
  if (!want.city && !want.phone) {
    // No bio to go on (Instagram Login, TikTok, YouTube…): the captions, once the read has them.
    if (!row.postsReady) {
      const { data: waiting } = await db
        .from("business_listings")
        .update({ waiting_posts_since: now.toISOString(), updated_at: now.toISOString() })
        .eq("tenant_id", tenantId)
        .eq("state", "searching")
        .select("tenant_id");
      if (waiting?.length) {
        await writeAudit(db, {
          tenantId,
          action: "listing_waiting_posts",
          actor: "system",
          details: { catchUpId: row.id },
        });
      }
      return;
    }
    const [captions, owner] = await Promise.all([readCaptions(deps, row), ownerArea(db, tenantId)]);
    area = owner;
    if (looksGenericName(want.name, handle)) {
      const better = nameFromTexts(captions);
      if (better) {
        want.name = better;
        nameFrom = "captions";
      }
    }
    const found = cityFromCaptions(captions, { country: owner.regionCode });
    if (found) {
      want.city = found.city;
      cityFrom = found.from;
      by = "name_city";
    } else {
      by = "name_only";
    }
    await saveWant();
    const extra = { captions: captions.length, by, nameFrom, cityFrom };
    // A generic name can't be searched for on its own, or with a city.
    if (looksGenericName(want.name, handle)) {
      return skip(found ? "no_query" : "online_only", extra);
    }
    // Name only: biased to the owner's country, or not searched at all.
    if (!found && !owner.regionCode) return skip("online_only", { ...extra, bias: null });
  }
  // The owner's area steers only a name-only search; a city or the business's phone is the place.
  const bias = biasForSearch(by, area);
  const query = by === "name_only" ? want.name?.trim() || null : listingQuery(want);
  if (!query) return skip("no_query");
  const { result, plausible, late } = await runSearch(deps, tenantId, want, query, now, {
    nameOnly: by === "name_only",
    bias,
    late: () => readingStoppedWaiting(deps, row.id),
  });
  await writeAudit(db, {
    tenantId,
    action: "listing_searched",
    actor: "system",
    details: {
      catchUpId: row.id,
      result,
      by,
      ...(nameFrom !== "profile" ? { nameFrom } : {}),
      ...(cityFrom !== "profile" ? { cityFrom } : {}),
      ...biasAudit(bias),
      ...(plausible !== undefined ? { plausible } : {}),
      ...(late ? { late: true } : {}),
    },
  });
}

/**
 * Whether the reading screen stopped waiting for this search (LISTING_WAIT_MS after the read was
 * first seen done), checked when the result is saved, on the clock of that moment.
 */
async function readingStoppedWaiting(deps: ListingDeps, catchUpId: string): Promise<boolean> {
  if (!catchUpId) return false;
  const { data } = await deps.db
    .from("catch_ups")
    .select("ready_at")
    .eq("id", catchUpId)
    .maybeSingle();
  return searchIsLate(data?.ready_at ?? null, deps.now ?? new Date());
}

/** An "Is this you?" nobody answered is settled this long after it was asked. */
export const ASKING_KEEP_MS = 30 * 60_000;

/**
 * The job (owner, 11 Dec): an "Is this you?" that sits unanswered (the owner left the reading
 * screen, put it off with Not now, or finished onboarding) is settled the background way after
 * ASKING_KEEP_MS, or at once when onboarding is done (the reading screen never shows again):
 * a single strong match goes to Business info "to check" (From Google), a pick of several is
 * not_found with Google's details dropped. No prompt. Audited.
 */
export async function settleUnansweredListings(
  db: ServiceClient,
  now: Date = new Date(),
): Promise<{ settled: number }> {
  const { data, error } = await db
    .from("business_listings")
    .select("tenant_id, candidates, updated_at, tenants!inner (onboarding_done_at)")
    .eq("state", "asking")
    .order("updated_at", { ascending: true })
    .limit(20);
  if (error) throw new Error(`unanswered listings lookup failed: ${error.message}`);
  let settled = 0;
  for (const row of data ?? []) {
    const done = !!row.tenants?.onboarding_done_at;
    const old = Date.parse(row.updated_at) <= now.getTime() - ASKING_KEEP_MS;
    if (!done && !old) continue;
    const places = storedPlaces(row.candidates);
    const place = places.length === 1 ? places[0] : null;
    const { data: saved, error: saveError } = await db
      .from("business_listings")
      .update(heldAsFacts(place, now))
      .eq("tenant_id", row.tenant_id)
      .eq("state", "asking")
      .select("tenant_id");
    if (saveError) throw new Error(`settling a listing failed: ${saveError.message}`);
    if (!saved?.length) continue;
    settled += 1;
    await writeAudit(db, {
      tenantId: row.tenant_id,
      action: "listing_settled",
      actor: "system",
      details: {
        result: place ? "found" : "not_found",
        cards: places.length,
        why: done ? "onboarding_done" : "unanswered",
      },
    });
  }
  return { settled };
}

// ---- one more try, in the background (owner, 11 Dec) --------------------------------------------

const RETRY_COLUMNS =
  "tenant_id, catch_up_id, state, skip_reason, created_at, retried_at, retry_checked_at, text_searches, details_calls, search_name, search_city, search_phone";

/**
 * The job: a first try that ended skipped (no_query, online_only) or not_found tries once more
 * when new information shows up within 14 days of it (listing-retry.ts), after onboarding only
 * (during setup the owner has Search again). Each business is looked at every few hours at most
 * (profile and post reads, no Google call); a retry is claimed by retried_at, so it happens once.
 * Audited with why it retried. No question to the owner: one strong match goes to Business info
 * as Google facts to check (state confirmed with no answer and no place id), nothing else does.
 */
export async function retryListingsWithNewInfo(
  deps: ListingDeps,
  opts: { tenantId?: string; limit?: number } = {},
): Promise<{ checked: number; retried: number }> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  const limit = opts.limit ?? 2;
  if (!deps.places) return { checked: 0, retried: 0 };
  let query = db
    .from("business_listings")
    .select(`${RETRY_COLUMNS}, tenants!inner (name, name_pending, onboarding_done_at)`)
    .in("state", ["not_found", "skipped"])
    .is("retried_at", null)
    .not("tenants.onboarding_done_at", "is", null)
    .gte("created_at", new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString())
    .order("retry_checked_at", { ascending: true, nullsFirst: true })
    .limit(20);
  if (opts.tenantId) query = query.eq("tenant_id", opts.tenantId);
  const { data, error } = await query;
  if (error) throw new Error(`listing retry lookup failed: ${error.message}`);
  const caps = { searches: SEARCHES_MAX, details: DETAILS_MAX };
  let checked = 0;
  let retried = 0;
  for (const row of data ?? []) {
    if (checked >= limit) break;
    if (deps.shouldContinue && !deps.shouldContinue()) break;
    if (!retryEligible(row as RetryRow, now, caps)) continue;
    // Claimed by its last check time, so two runs don't look at the same business.
    let claim = db
      .from("business_listings")
      .update({ retry_checked_at: now.toISOString() })
      .eq("tenant_id", row.tenant_id)
      .is("retried_at", null);
    claim = row.retry_checked_at
      ? claim.eq("retry_checked_at", row.retry_checked_at)
      : claim.is("retry_checked_at", null);
    const { data: claimed } = await claim.select("tenant_id");
    if (!claimed?.length) continue;
    checked += 1;
    try {
      if (await retryOne(deps, row, now)) retried += 1;
    } catch (err) {
      Sentry.captureException(err, { extra: { tenantId: row.tenant_id, step: "listing_retry" } });
      await alertPlacesTrouble(deps, err);
    }
  }
  return { checked, retried };
}

interface RetryDbRow {
  tenant_id: string;
  catch_up_id: string | null;
  state: string;
  search_name: string | null;
  search_city: string | null;
  search_phone: string | null;
  tenants: { name: string; name_pending: boolean } | null;
}

/** One business: what the profiles and posts say now; one retry if something is new. */
async function retryOne(deps: ListingDeps, l: RetryDbRow, now: Date): Promise<boolean> {
  const { db } = deps;
  const tenantId = l.tenant_id;
  const { data: read } = l.catch_up_id
    ? await db.from("catch_ups").select(CATCH_UP_COLUMNS).eq("id", l.catch_up_id).maybeSingle()
    : { data: null };
  const row: CatchUpRow = read
    ? { ...toCatchUpRow(read), postsReady: true }
    : {
        id: "",
        tenant_id: tenantId,
        zernio_account_id: null,
        platform: null,
        handle: null,
        postsReady: true,
      };
  const accounts = await accountsToRead(db, row);
  const sources = await Promise.all(accounts.map((a) => readClues(deps.social(), a)));
  const clues = combineClues(sources);
  if (looksCreator(clues.category)) return false;
  const handle = row.handle?.replace(/^@/, "") ?? null;
  const tenant = l.tenants;
  let name = (tenant && !tenant.name_pending ? tenant.name : null) ?? clues.name;
  if (looksGenericName(name, handle)) name = nameFromTexts(sources.map((s) => s.text)) ?? name;
  const want: ListingWant = { name, city: clues.city, phone: clues.phone };
  let cityFrom: "profile" | "caption_text" | "hashtag" = "profile";
  if (!want.city && !want.phone) {
    const [captions, owner] = await Promise.all([readCaptions(deps, row), ownerArea(db, tenantId)]);
    if (looksGenericName(want.name, handle)) want.name = nameFromTexts(captions) ?? want.name;
    const found = cityFromCaptions(captions, { country: owner.regionCode });
    if (found) {
      want.city = found.city;
      cityFrom = found.from;
    }
  }
  const before: ListingWant = { name: l.search_name, city: l.search_city, phone: l.search_phone };
  const reasons = retryReasons(before, want, handle);
  if (!reasons.length) return false;
  const query = listingQuery(want);
  if (!query) return false;
  const { data: claimed } = await db
    .from("business_listings")
    .update({
      retried_at: now.toISOString(),
      search_name: want.name?.slice(0, 120) ?? null,
      search_city: want.city?.slice(0, 80) ?? null,
      search_phone: want.phone?.slice(0, 40) ?? null,
      updated_at: now.toISOString(),
    })
    .eq("tenant_id", tenantId)
    .is("retried_at", null)
    .eq("state", l.state)
    .select("tenant_id");
  if (!claimed?.length) return false;
  const by = want.city ? "name_city" : "name_phone";
  let result: SearchResult;
  try {
    // Name and city or phone: no owner-area bias (biasForSearch).
    result = (await runSearch(deps, tenantId, want, query, now, { background: true })).result;
  } catch (err) {
    await db
      .from("business_listings")
      .update({ state: "not_found", skip_reason: null, candidates: [], google_until: null })
      .eq("tenant_id", tenantId);
    await writeAudit(db, {
      tenantId,
      action: "listing_retried",
      actor: "system",
      details: { reasons, by, result: "failed", from: l.state },
    });
    throw err;
  }
  await writeAudit(db, {
    tenantId,
    action: "listing_retried",
    actor: "system",
    details: {
      reasons,
      by,
      result,
      from: l.state,
      ...(cityFrom !== "profile" ? { cityFrom } : {}),
    },
  });
  return true;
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
    result = (await runSearch(deps, input.tenantId, want, query, now)).result;
  } catch (err) {
    Sentry.captureException(err, { extra: { tenantId: input.tenantId, step: "search_again" } });
    await alertPlacesTrouble(deps, err);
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
