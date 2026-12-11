import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadCatchUpProgress } from "@/features/catch-up/reveal-data";
import { loadKnowFaster, loadReadingHold } from "@/features/knowledge-base/know-faster-data";
import { LISTING_WAIT_MS } from "@/features/knowledge-base/listing-hold";
import { resultsGate } from "@/features/setup/quiet-path";
import {
  answerListing,
  checkGoogleFact,
  dropOldGoogleDetails,
  findListingsAfterConnect,
  pendingGoogleFacts,
  retryListingsWithNewInfo,
  searchListingAgain,
  settleUnansweredListings,
  skipStaleSearches,
} from "@/features/knowledge-base/listing-run";
import {
  addWebsite,
  declineWebsite,
  failStaleWebsiteReads,
  WEBSITES_MAX,
  readPendingWebsites,
} from "@/features/knowledge-base/website-run";
import type { LlmClient } from "@/lib/llm/client";
import type { Email, Mailer } from "@/lib/email/mailer";
import { MockPlacesClient } from "@/lib/places/mock";
import { PlacesError } from "@/lib/places/types";
import { MockSocialProvider } from "@/lib/social/mock";
import {
  EMPTY_ACCOUNT_CATEGORY,
  EMPTY_ACCOUNT_PROFILE,
  type AccountPost,
  type AccountProfile,
} from "@/lib/social/types";
import { mockFetchDeps } from "@/lib/web-read/mock";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// Know the business faster (board RKnowFaster, 10 Dec), against local Supabase with the mock
// Zernio, the mock Google and canned web pages (no real calls, rule 14): the search at first
// connect and its call cap, Yes / Not me / Search again, Google facts checked into Business info,
// the website read into facts to check, the 30-day drop, and what the reading screen shows.
const db = serviceClient();
const social = new MockSocialProvider();
const userIds: string[] = [];
const tenantIds: string[] = [];

/** A stub LLM that answers with the call's mock (the website facts' deterministic answer). */
const llm: LlmClient = {
  async embed() {
    return { embedding: Array<number>(1536).fill(0.01), model: "stub-embed" };
  },
  async generateObject(input) {
    return { object: input.schema.parse(input.mock?.()), model: "stub" };
  },
  async runTools() {
    throw new Error("not used");
  },
};

async function business(
  name: string,
  profile: { about: string; website?: string | null; category?: string },
) {
  const { data } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  const userId = data.user!.id;
  userIds.push(userId);
  const { data: rows } = await db.rpc("create_owner_tenant", { p_user_id: userId, p_name: name });
  const tenantId = rows![0].tenant_id as string;
  tenantIds.push(tenantId);
  await db.from("tenants").update({ name_pending: false }).eq("id", tenantId);
  const zernio = `mock_instagram_${randomUUID().slice(0, 8)}`;
  const { data: account } = await db
    .from("social_accounts")
    .insert({ tenant_id: tenantId, zernio_account_id: zernio, platform: "instagram" })
    .select("id")
    .single();
  const { data: cu, error } = await db
    .from("catch_ups")
    .insert({
      tenant_id: tenantId,
      social_account_id: account!.id,
      zernio_account_id: zernio,
      platform: "instagram",
      account_key: `instagram:@${randomUUID().slice(0, 8)}`,
      handle: "sunny",
    })
    .select("id")
    .single();
  if (error) throw error;
  social.businessProfiles.set(zernio, {
    source: "instagram_profile",
    name,
    about: profile.about,
    website: profile.website ?? null,
    phone: null,
    emails: [],
    hours: {},
    captions: [],
  });
  social.accountCategories.set(zernio, {
    name,
    category: profile.category ?? null,
    bio: profile.about,
    website: profile.website ?? null,
    description: null,
  });
  return { tenantId, userId, catchUpId: cu!.id };
}

const listing = async (tenantId: string) =>
  (await db.from("business_listings").select("*").eq("tenant_id", tenantId).single()).data!;
const actions = async (tenantId: string) =>
  (await db.from("audit_log").select("action, details").eq("tenant_id", tenantId)).data!;

afterAll(async () => {
  for (const id of tenantIds) await db.from("tenants").delete().eq("id", id);
  for (const id of userIds) await db.auth.admin.deleteUser(id);
});

describe("Lane 1: Google listing found", () => {
  const places = new MockPlacesClient();
  let sunny: Awaited<ReturnType<typeof business>>;
  beforeAll(async () => {
    sunny = await business("Sunny Side Bakery", {
      about: "Fresh bread daily 🍞\n📍 Cebu City\nDM to order",
      website: "https://sunny.example.com",
    });
  });

  it("searches once at the first connect, details its results (up to 3), and asks", async () => {
    await findListingsAfterConnect(
      { db, places, social: () => social },
      { tenantId: sunny.tenantId },
    );
    const row = await listing(sunny.tenantId);
    expect(row).toMatchObject({
      state: "asking",
      text_searches: 1,
      details_calls: 2,
      place_id: null,
      search_city: "Cebu City",
      website_state: "pending",
      website_from: "bio",
    });
    expect(row.google_until).not.toBeNull();
    expect(places.searches).toEqual(["Sunny Side Bakery, Cebu City"]);
    // Once per brand: another kick does nothing.
    await findListingsAfterConnect(
      { db, places, social: () => social },
      { tenantId: sunny.tenantId },
    );
    expect(places.searches).toHaveLength(1);
    const audit = await actions(sunny.tenantId);
    expect(audit.find((a) => a.action === "listing_searched")?.details).toMatchObject({
      result: "asking",
    });
    // Ids only in the audit row.
    expect(JSON.stringify(audit)).not.toContain("Gorordo");
  });

  it("the reading screen shows the card and the website being read", async () => {
    const view = await loadKnowFaster(db, sunny.tenantId, "instagram");
    expect(view?.ask?.cards[0]).toMatchObject({
      name: "Sunny Side Bakery",
      adds: "hours, phone, address and takeout",
    });
    expect(view?.readingWebsite).toBe("sunny.example.com");
    expect(view?.askWebsite).toBe(false);
  });

  it("Yes keeps the place id and lists Google's facts to check", async () => {
    const placeId = (await listing(sunny.tenantId)).candidates as { placeId: string }[];
    const r = await answerListing(db, {
      tenantId: sunny.tenantId,
      userId: sunny.userId,
      answer: "yes",
      placeId: placeId[0].placeId,
    });
    expect(r.ok).toBe(true);
    const row = await listing(sunny.tenantId);
    expect(row.state).toBe("confirmed");
    expect(row.place_id).toBe(placeId[0].placeId);
    expect(row.pending_facts.sort()).toEqual(["address", "hours", "phone", "service"]);
    // Nothing from Google is in Business info until it's checked.
    const { data: kb } = await db
      .from("kb_entries")
      .select("id")
      .eq("tenant_id", sunny.tenantId)
      .eq("found_source", "google_listing");
    expect(kb).toEqual([]);
    expect((await actions(sunny.tenantId)).map((a) => a.action)).toContain("listing_confirmed");
  });

  it("checking a Google fact makes it the owner's own topic", async () => {
    const saved = await checkGoogleFact(db, {
      tenantId: sunny.tenantId,
      userId: sunny.userId,
      key: "hours",
    });
    expect(saved).not.toBeNull();
    const { data: entry } = await db
      .from("kb_entries")
      .select("title, needs_check, found_source, checked_by")
      .eq("id", saved!.kbEntryId)
      .single();
    expect(entry).toEqual({
      title: "Opening hours",
      needs_check: false,
      found_source: "google_listing",
      checked_by: sunny.userId,
    });
    expect(pendingGoogleFacts(await listing(sunny.tenantId)).map((f) => f.key)).toEqual([
      "address",
      "phone",
      "service",
    ]);
    // A second tap adds nothing.
    expect(
      await checkGoogleFact(db, { tenantId: sunny.tenantId, userId: sunny.userId, key: "hours" }),
    ).toBeNull();
  });

  it("reads the website into facts to check, with the page they came from", async () => {
    const r = await readPendingWebsites(
      { db, llm, fetch: mockFetchDeps() },
      { tenantId: sunny.tenantId },
    );
    expect(r.read).toBe(1);
    const row = await listing(sunny.tenantId);
    expect(row).toMatchObject({
      website_state: "done",
      website_pages: 3,
      website_link_in_bio: false,
    });
    const { data: kb } = await db
      .from("kb_entries")
      .select("title, content, needs_check, found_source, found_url")
      .eq("tenant_id", sunny.tenantId)
      .eq("found_source", "website");
    expect(kb).toEqual([
      {
        title: "Prices",
        content: "Sourdough loaf: ₱220\nEnsaymada (box of 6): ₱300",
        needs_check: true,
        found_source: "website",
        found_url: "https://sunny.example.com/prices",
      },
    ]);
    const view = await loadKnowFaster(db, sunny.tenantId, "instagram");
    expect(view?.rows.map((x) => [x.label, x.what, x.toCheck])).toEqual([
      ["From Google", "Phone, address, takeout", 3],
      ["From your website", "2 prices", 1],
    ]);
  });

  it("Google's details go 30 days after the search; the place id stays", async () => {
    const later = new Date(Date.now() + 31 * 24 * 60 * 60 * 1000);
    // As if the website had come from Google's listing: its address goes too.
    await db
      .from("business_listings")
      .update({ website_from: "google" })
      .eq("tenant_id", sunny.tenantId);
    await dropOldGoogleDetails(db, later);
    const row = await listing(sunny.tenantId);
    expect(row.candidates).toEqual([]);
    expect(row.pending_facts).toEqual([]);
    expect(row.place_id).not.toBeNull();
    expect(row).toMatchObject({ website_url: null, website_from: null, website_state: "done" });
  });
});

describe("Not me, Search again and the call cap", () => {
  it("no match: nothing asked; Search again uses the lookups left; then no more", async () => {
    const places = new MockPlacesClient();
    const b = await business("Moon Bakery", { about: "📍 Davao" });
    // The first search finds two listings that aren't this business: both detailed, nothing asked.
    places.results.set("Moon Bakery, Davao", ["p_a", "p_b"]);
    const other = (id: string) => ({
      placeId: id,
      name: "Sun Bakery",
      address: "Cebu City",
      phone: null,
      website: null,
      types: [],
      rating: null,
      ratingCount: null,
      dineIn: null,
      takeout: null,
      delivery: null,
      summary: null,
      hours: [],
    });
    places.details.set("p_a", other("p_a"));
    places.details.set("p_b", other("p_b"));
    await findListingsAfterConnect({ db, places, social: () => social }, { tenantId: b.tenantId });
    const row = await listing(b.tenantId);
    expect(row).toMatchObject({ state: "not_found", text_searches: 1, details_calls: 2 });
    expect(row.candidates).toEqual([]);
    // 2 of 4 lookups left: Search again is offered and uses them; after that, no more searches.
    const view = await loadKnowFaster(db, b.tenantId, "instagram");
    expect(view?.searchAgain).toEqual({ name: "Moon Bakery", city: "Davao" });
    await searchListingAgain(
      { db, places, social: () => social },
      { tenantId: b.tenantId, userId: b.userId, name: "Moon Bakery", city: "Davao City" },
    );
    expect(await listing(b.tenantId)).toMatchObject({ text_searches: 2, details_calls: 4 });
    const third = await searchListingAgain(
      { db, places, social: () => social },
      { tenantId: b.tenantId, userId: b.userId, name: "Moon", city: "Davao" },
    );
    expect(third.result).toBe("no_calls_left");
    expect(places.searches).toHaveLength(2);
  });

  it("Not me, then Search again finds it", async () => {
    const places = new MockPlacesClient();
    const b = await business("Star Cakes", { about: "📍 Iloilo" });
    await findListingsAfterConnect({ db, places, social: () => social }, { tenantId: b.tenantId });
    expect((await listing(b.tenantId)).state).toBe("asking");
    await answerListing(db, { tenantId: b.tenantId, userId: b.userId, answer: "not_me" });
    let row = await listing(b.tenantId);
    expect(row).toMatchObject({ state: "not_me", candidates: [], google_until: null });
    const view = await loadKnowFaster(db, b.tenantId, "instagram");
    expect(view?.searchAgain).toEqual({ name: "Star Cakes", city: "Iloilo" });
    const again = await searchListingAgain(
      { db, places, social: () => social },
      { tenantId: b.tenantId, userId: b.userId, name: "Star Cakes", city: "Iloilo City" },
    );
    expect(again.result).toBe("asking");
    row = await listing(b.tenantId);
    expect(row).toMatchObject({ state: "asking", text_searches: 2, details_calls: 4 });
    // The cap: nothing more, ever.
    await answerListing(db, { tenantId: b.tenantId, userId: b.userId, answer: "not_on_google" });
    const third = await searchListingAgain(
      { db, places, social: () => social },
      { tenantId: b.tenantId, userId: b.userId, name: "Star", city: "Iloilo" },
    );
    expect(third.result).toBe("no_calls_left");
    expect(places.searches).toHaveLength(2);
    const audit = (await actions(b.tenantId)).map((a) => a.action);
    expect(audit).toEqual(expect.arrayContaining(["listing_not_me", "listing_searched_again"]));
  });
});

describe("Lanes 2 and 3: no Google", () => {
  it("an online creator skips Google and reads the link in bio", async () => {
    const places = new MockPlacesClient();
    const b = await business("Pixel & Pine", {
      about: "Canva templates for small brands ✨",
      website: "https://linktr.ee/pixelandpine",
      category: "Digital creator",
    });
    await findListingsAfterConnect({ db, places, social: () => social }, { tenantId: b.tenantId });
    expect(await listing(b.tenantId)).toMatchObject({
      state: "skipped",
      skip_reason: "online_only",
      text_searches: 0,
      website_state: "pending",
    });
    expect(places.searches).toEqual([]);
    await readPendingWebsites({ db, llm, fetch: mockFetchDeps() }, { tenantId: b.tenantId });
    const view = await loadKnowFaster(db, b.tenantId, "instagram");
    expect(view?.noListingLine).toBe(true);
    expect(view?.rows[0]).toMatchObject({
      label: "From your link in bio",
      where: "linktr.ee/pixelandpine",
      what: "2 prices",
    });
    expect(view?.skippedSocial).toBe("TikTok and Pinterest");
  });

  it("no website and no listing: asks once; a bad address is refused; I don't have one stops it", async () => {
    const b = await business("Bea's Nails", { about: "Home nail studio 💅" });
    await findListingsAfterConnect(
      { db, places: null, social: () => social },
      { tenantId: b.tenantId },
    );
    expect(await listing(b.tenantId)).toMatchObject({ state: "skipped", skip_reason: "no_google" });
    expect((await loadKnowFaster(db, b.tenantId, "facebook"))?.askWebsite).toBe(true);
    expect(
      (
        await addWebsite(db, {
          tenantId: b.tenantId,
          userId: b.userId,
          url: "http://localhost:3000",
        })
      ).ok,
    ).toBe(false);
    expect(
      (await addWebsite(db, { tenantId: b.tenantId, userId: b.userId, url: "instagram.com/bea" }))
        .ok,
    ).toBe(false);
    expect(
      (await addWebsite(db, { tenantId: b.tenantId, userId: b.userId, url: "linktr.ee/beasnails" }))
        .ok,
    ).toBe(true);
    expect(await listing(b.tenantId)).toMatchObject({
      website_state: "pending",
      website_from: "owner",
      website_url: "https://linktr.ee/beasnails",
    });

    const c = await business("Quiet Studio", { about: "Hello" });
    await findListingsAfterConnect(
      { db, places: null, social: () => social },
      { tenantId: c.tenantId },
    );
    expect((await declineWebsite(db, { tenantId: c.tenantId, userId: c.userId })).ok).toBe(true);
    expect((await loadKnowFaster(db, c.tenantId, "facebook"))?.askWebsite).toBe(false);
    expect((await actions(c.tenantId)).map((a) => a.action)).toContain("website_declined");
    expect((await actions(b.tenantId)).map((a) => a.action)).toContain("website_added");
  });

  it("businesses already through onboarding never search", async () => {
    const places = new MockPlacesClient();
    const b = await business("Old Shop", { about: "📍 Manila" });
    await db
      .from("tenants")
      .update({ onboarding_done_at: new Date().toISOString() })
      .eq("id", b.tenantId);
    await findListingsAfterConnect({ db, places, social: () => social }, { tenantId: b.tenantId });
    const { data } = await db
      .from("business_listings")
      .select("tenant_id")
      .eq("tenant_id", b.tenantId);
    expect(data).toEqual([]);
  });

  it("a read or a search stopped half-way ends, so the owner can try again", async () => {
    const b = await business("Stopped Shop", { about: "Hello" });
    const old = new Date(Date.now() - 20 * 60_000).toISOString();
    await db.from("business_listings").insert({
      tenant_id: b.tenantId,
      state: "searching",
      website_url: "https://stopped.example.com/",
      website_from: "owner",
      website_state: "reading",
      updated_at: old,
    });
    const fresh = await business("Busy Shop", { about: "Hello" });
    await db.from("business_listings").insert({
      tenant_id: fresh.tenantId,
      state: "searching",
      website_state: "reading",
      website_url: "https://busy.example.com/",
    });
    const now = new Date();
    expect(await failStaleWebsiteReads(db, now)).toBeGreaterThanOrEqual(1);
    expect(await skipStaleSearches(db, now)).toBeGreaterThanOrEqual(1);
    expect(await listing(b.tenantId)).toMatchObject({
      state: "skipped",
      skip_reason: "failed",
      website_state: "failed",
    });
    // Still within its time: left alone.
    expect(await listing(fresh.tenantId)).toMatchObject({
      state: "searching",
      website_state: "reading",
    });
    // "Read it" again works on a failed read.
    expect(
      (
        await addWebsite(db, {
          tenantId: b.tenantId,
          userId: b.userId,
          url: "https://stopped.example.com/",
        })
      ).ok,
    ).toBe(true);
    const acts = (await actions(b.tenantId)).map((a) => a.action);
    expect(acts).toContain("website_read");
    expect(acts).toContain("listing_skipped");
  });

  it("an owner gives one business at most 5 addresses to read", async () => {
    const b = await business("Many Sites", { about: "Hello" });
    await db
      .from("business_listings")
      .insert({ tenant_id: b.tenantId, state: "skipped", skip_reason: "no_query" });
    for (let i = 0; i < WEBSITES_MAX; i += 1) {
      expect(
        (
          await addWebsite(db, {
            tenantId: b.tenantId,
            userId: b.userId,
            url: `https://s${i}.example.com/`,
          })
        ).ok,
      ).toBe(true);
      await db
        .from("business_listings")
        .update({ website_state: "failed" })
        .eq("tenant_id", b.tenantId);
    }
    expect(
      await addWebsite(db, {
        tenantId: b.tenantId,
        userId: b.userId,
        url: "https://s9.example.com/",
      }),
    ).toEqual({ ok: false, limit: true });
  });
});

describe("Every platform (11 Dec): profiles read through Zernio reach a search", () => {
  /** A brand whose first connect is `platform`, with what its profile says (mock Zernio). */
  async function brandOn(
    name: string,
    platform: string,
    profile: Partial<AccountProfile>,
    opts: { namePending?: boolean } = {},
  ) {
    const { data } = await anonClient().auth.signUp({
      email: uniqueEmail(),
      password: "password123",
    });
    const userId = data.user!.id;
    userIds.push(userId);
    const { data: rows } = await db.rpc("create_owner_tenant", {
      p_user_id: userId,
      p_name: name,
    });
    const tenantId = rows![0].tenant_id as string;
    tenantIds.push(tenantId);
    await db
      .from("tenants")
      .update({ name_pending: opts.namePending ?? false })
      .eq("id", tenantId);
    const zernio = await addAccount(tenantId, platform, profile);
    const { data: account } = await db
      .from("social_accounts")
      .select("id")
      .eq("zernio_account_id", zernio)
      .single();
    const { data: cu, error } = await db
      .from("catch_ups")
      .insert({
        tenant_id: tenantId,
        social_account_id: account!.id,
        zernio_account_id: zernio,
        platform,
        account_key: `${platform}:@${randomUUID().slice(0, 8)}`,
        handle: "brand",
      })
      .select("id")
      .single();
    if (error) throw error;
    return { tenantId, userId, zernio, catchUpId: cu!.id };
  }

  /** The read has listed the account's own posts (Quiet accounts). */
  const postsRead = async (catchUpId: string) => {
    await db
      .from("catch_ups")
      .update({ own_posts_checked_at: new Date().toISOString() })
      .eq("id", catchUpId);
  };

  async function addAccount(tenantId: string, platform: string, profile: Partial<AccountProfile>) {
    const zernio = `mock_${platform}_${randomUUID().slice(0, 8)}`;
    await db
      .from("social_accounts")
      .insert({ tenant_id: tenantId, zernio_account_id: zernio, platform, username: "brand" });
    social.accountProfiles.set(zernio, { ...EMPTY_ACCOUNT_PROFILE, ...profile });
    return zernio;
  }

  it("a LinkedIn-only business: the organization's description gives the city", async () => {
    const places = new MockPlacesClient();
    const b = await brandOn(
      "Harbour Bean",
      "linkedin",
      { name: "Harbour Bean Café", bio: "Specialty coffee roasters based in Iloilo City." },
      { namePending: true },
    );
    await findListingsAfterConnect({ db, places, social: () => social }, { tenantId: b.tenantId });
    expect(places.searches).toEqual(["Harbour Bean Café, Iloilo City"]);
    expect(await listing(b.tenantId)).toMatchObject({
      state: "asking",
      search_name: "Harbour Bean Café",
      search_city: "Iloilo City",
    });
  });

  it("a TikTok-only business: Zernio gives only the name, so it stays online-only", async () => {
    const places = new MockPlacesClient();
    const b = await brandOn("Lola's Kakanin", "tiktok", { name: "lolaskakanin" });
    await findListingsAfterConnect({ db, places, social: () => social }, { tenantId: b.tenantId });
    // No bio (11 Dec): it waits for the read's posts first.
    expect(await listing(b.tenantId)).toMatchObject({ state: "searching" });
    expect((await listing(b.tenantId)).waiting_posts_since).not.toBeNull();
    await postsRead(b.catchUpId);
    // No captions with a city, and nothing known about where the owner is: no search.
    await findListingsAfterConnect({ db, places, social: () => social }, { tenantId: b.tenantId });
    expect(places.searches).toEqual([]);
    expect(await listing(b.tenantId)).toMatchObject({
      state: "skipped",
      skip_reason: "online_only",
      waiting_posts_since: null,
    });
  });

  it("TikTok first, WhatsApp connected too: the WhatsApp number reaches a search", async () => {
    const places = new MockPlacesClient();
    const b = await brandOn("Lola's Kakanin", "tiktok", { name: "lolaskakanin" });
    await addAccount(b.tenantId, "whatsapp", {
      name: "Lola's Kakanin",
      phone: "+63 917 555 0142",
    });
    await findListingsAfterConnect({ db, places, social: () => social }, { tenantId: b.tenantId });
    expect(places.searches).toEqual(["Lola's Kakanin +63 917 555 0142"]);
    expect(await listing(b.tenantId)).toMatchObject({
      state: "asking",
      search_phone: "+63 917 555 0142",
    });
  });

  it("several accounts: what each says is combined, an empty one wipes nothing", async () => {
    const places = new MockPlacesClient();
    const b = await brandOn("Tala Florals", "youtube", { name: "Tala Florals" });
    await addAccount(b.tenantId, "threads", {});
    await addAccount(b.tenantId, "linkedin", { bio: "Flowers for every occasion 📍 Dumaguete" });
    await addAccount(b.tenantId, "googlebusiness", { website: "https://tala.example.com" });
    await findListingsAfterConnect({ db, places, social: () => social }, { tenantId: b.tenantId });
    expect(places.searches).toEqual(["Tala Florals, Dumaguete"]);
    expect(await listing(b.tenantId)).toMatchObject({
      search_city: "Dumaguete",
      website_url: "https://tala.example.com/",
      website_from: "bio",
      website_state: "pending",
    });
  });

  it("nothing to match on: still online-only, no search", async () => {
    const places = new MockPlacesClient();
    const b = await brandOn("Plain Brand", "pinterest", { name: "Plain Brand" });
    await postsRead(b.catchUpId);
    await findListingsAfterConnect({ db, places, social: () => social }, { tenantId: b.tenantId });
    expect(places.searches).toEqual([]);
    expect(await listing(b.tenantId)).toMatchObject({
      state: "skipped",
      skip_reason: "online_only",
    });
  });

  const post = (message: string, i: number): AccountPost => ({
    id: `post_${i}`,
    message,
    createdTime: new Date(Date.now() - i * 86_400_000).toISOString(),
    permalink: null,
    picture: null,
    mediaType: "IMAGE",
    commentCount: 0,
    likeCount: 3,
  });

  /** Where the owner is: their phone country and the device's time zone at connect. */
  async function ownerIn(b: { tenantId: string; userId: string }, country: string, tz: string) {
    await db.from("user_contact").insert({
      user_id: b.userId,
      phone: country === "US" ? "+13055550142" : "+639175550142",
      country,
    });
    await db.from("connect_attempts").insert({
      tenant_id: b.tenantId,
      user_id: b.userId,
      platform: "instagram",
      client: { timezone: tz },
    });
  }

  describe("No bio (11 Dec): captions and a name-only search near the owner", () => {
    afterAll(() => {
      social.accountPosts = [];
    });

    it("Instagram Login, a generic name: the captions give the name and the city", async () => {
      const places = new MockPlacesClient();
      const b = await brandOn(
        "Test Page",
        "instagram",
        { name: "Test Page" },
        { namePending: true },
      );
      // Instagram Login: Zernio's business discovery gives nothing; only the display name.
      social.accountCategories.set(b.zernio, { ...EMPTY_ACCOUNT_CATEGORY, name: "Test Page" });
      // The staging case (11 Dec): the owner's phone is Philippine, the business is in Florida.
      await ownerIn(b, "PH", "Asia/Manila");
      social.accountPosts = [
        post("Sunset cruise tonight with Zen Marine Charters 🌅 #boatlife", 0),
        post("Book now! 123 Harbor Rd, Miami, Florida 32550", 1),
        post("Welcome to Miami 🎶", 2),
        // Two captions must agree on the city (11 Dec).
        post("Sunrise trips daily 📍 Miami, FL", 3),
      ];
      const deps = { db, places, social: () => social };
      await findListingsAfterConnect(deps, { tenantId: b.tenantId });
      // At connect the read has no posts yet: it waits, no search.
      expect(places.searches).toEqual([]);
      expect(await listing(b.tenantId)).toMatchObject({ state: "searching" });
      expect((await actions(b.tenantId)).map((a) => a.action)).toContain("listing_waiting_posts");
      // Not stale while it waits.
      expect(
        await skipStaleSearches(db, new Date(Date.now() + 11 * 60_000)),
      ).toBeGreaterThanOrEqual(0);
      expect(await listing(b.tenantId)).toMatchObject({ state: "searching" });

      await postsRead(b.catchUpId);
      await findListingsAfterConnect(deps, { tenantId: b.tenantId });
      expect(places.searches).toEqual(["Zen Marine Charters, Miami"]);
      // The city is the place: the owner's phone country doesn't steer the search.
      expect(places.searchInputs[0].regionCode).toBeUndefined();
      expect(places.searchInputs[0].locationBias).toBeUndefined();
      const row = await listing(b.tenantId);
      expect(row).toMatchObject({
        state: "asking",
        search_name: "Zen Marine Charters",
        search_city: "Miami",
        waiting_posts_since: null,
        text_searches: 1,
      });
      const audit = await actions(b.tenantId);
      expect(audit.find((a) => a.action === "listing_searched")?.details).toMatchObject({
        result: "asking",
        by: "name_city",
        nameFrom: "captions",
        cityFrom: "caption_text",
        region: null,
        regionFrom: null,
        area: false,
      });
      // Never caption text in the audit.
      expect(JSON.stringify(audit)).not.toMatch(/Harbor|Sunset|Welcome/);
      // Once: another pass does nothing.
      await findListingsAfterConnect(deps, { tenantId: b.tenantId });
      expect(places.searches).toHaveLength(1);
    });

    it("name only, one strong match near the owner: asks", async () => {
      const places = new MockPlacesClient();
      const b = await brandOn("Blue Fin Tours", "tiktok", { name: "bluefintours" });
      await ownerIn(b, "US", "America/New_York");
      social.accountPosts = [post("What a day on the water!", 0)];
      places.results.set("Blue Fin Tours", ["one_a", "one_b"]);
      const card = (await new MockPlacesClient().placeDetails(
        (await new MockPlacesClient().textSearch({ query: "Blue Fin Tours, Miami" }))[0],
      ))!;
      places.details.set("one_a", { ...card, placeId: "one_a", name: "Blue Fin Tours" });
      places.details.set("one_b", { ...card, placeId: "one_b", name: "Harbor Kayak Rentals" });
      await postsRead(b.catchUpId);
      await findListingsAfterConnect(
        { db, places, social: () => social },
        { tenantId: b.tenantId },
      );
      expect(places.searches).toEqual(["Blue Fin Tours"]);
      expect(places.searchInputs[0].regionCode).toBe("US");
      expect(places.searchInputs[0].locationBias).toHaveProperty("rectangle");
      const row = await listing(b.tenantId);
      expect(row.state).toBe("asking");
      expect((row.candidates as { placeId: string }[]).map((c) => c.placeId)).toEqual(["one_a"]);
      expect(
        (await actions(b.tenantId)).find((a) => a.action === "listing_searched")?.details,
      ).toMatchObject({ by: "name_only", result: "asking", plausible: 1, regionFrom: "phone" });
    });

    it("name only, two plausible listings: asks nothing", async () => {
      const places = new MockPlacesClient();
      const b = await brandOn("Coral Reef Charters", "youtube", { name: "Coral Reef Charters" });
      await ownerIn(b, "US", "America/New_York");
      social.accountPosts = [];
      places.results.set("Coral Reef Charters", ["two_a", "two_b"]);
      const card = (await new MockPlacesClient().placeDetails(
        (await new MockPlacesClient().textSearch({ query: "Coral Reef Charters, Miami" }))[0],
      ))!;
      places.details.set("two_a", { ...card, placeId: "two_a", name: "Coral Reef Charters" });
      places.details.set("two_b", { ...card, placeId: "two_b", name: "Coral Reef Charters" });
      await postsRead(b.catchUpId);
      await findListingsAfterConnect(
        { db, places, social: () => social },
        { tenantId: b.tenantId },
      );
      expect(places.searches).toEqual(["Coral Reef Charters"]);
      const row = await listing(b.tenantId);
      expect(row).toMatchObject({ state: "not_found", candidates: [], google_until: null });
      expect(
        (await actions(b.tenantId)).find((a) => a.action === "listing_searched")?.details,
      ).toMatchObject({ by: "name_only", result: "not_found", plausible: 2 });
    });

    it("a read that never lists its posts: the search goes on after the wait", async () => {
      const places = new MockPlacesClient();
      const b = await brandOn("Lagoon Paddle Co", "tiktok", { name: "Lagoon Paddle Co" });
      await ownerIn(b, "US", "America/New_York");
      social.accountPosts = [post("📍 Tampa", 0), post("Paddle tours daily 📍 Tampa", 1)];
      await findListingsAfterConnect(
        { db, places, social: () => social },
        { tenantId: b.tenantId },
      );
      expect(places.searches).toEqual([]);
      await findListingsAfterConnect(
        { db, places, social: () => social, now: new Date(Date.now() + 16 * 60_000) },
        { tenantId: b.tenantId },
      );
      expect(places.searches).toEqual(["Lagoon Paddle Co, Tampa"]);
    });
  });
});

describe("Google errors staff must fix (11 Dec)", () => {
  afterAll(async () => {
    await db.from("platform_state").delete().eq("key", "places_alerts");
  });

  it("a refused key fails the search and tells staff once a day, with no business data", async () => {
    await db.from("platform_state").delete().eq("key", "places_alerts");
    const sent: Email[] = [];
    const mailer: Mailer = {
      async send(email) {
        sent.push(email);
        return { providerId: "m1", mode: "sent" };
      },
    };
    const refused = new MockPlacesClient();
    refused.textSearch = async () => {
      throw new PlacesError("text search failed", 403, "auth");
    };
    const deps = { db, places: refused, social: () => social, mailer, operatorEmail: "ops@x.test" };
    const a = await business("Refused Key Bakery", { about: "📍 Cebu City" });
    const b = await business("Refused Key Grill", { about: "📍 Cebu City" });
    await findListingsAfterConnect(deps, { tenantId: a.tenantId });
    await findListingsAfterConnect(deps, { tenantId: b.tenantId });
    expect(await listing(a.tenantId)).toMatchObject({ state: "skipped", skip_reason: "failed" });
    expect(await listing(b.tenantId)).toMatchObject({ state: "skipped", skip_reason: "failed" });
    // Two failures, one email.
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual(["ops@x.test"]);
    expect(sent[0].subject).toMatch(/Google Places key refused/);
    expect(JSON.stringify(sent[0])).not.toMatch(/Refused Key|Cebu|Bakery|Grill/);
    const { data: state } = await db
      .from("platform_state")
      .select("value")
      .eq("key", "places_alerts")
      .single();
    expect(state!.value).toEqual({ auth: new Date().toISOString().slice(0, 10) });

    // A quota error the same day is another kind: told once too.
    refused.textSearch = async () => {
      throw new PlacesError("text search failed", 429, "quota");
    };
    const c = await business("Quota Hit Cafe", { about: "📍 Cebu City" });
    await findListingsAfterConnect(deps, { tenantId: c.tenantId });
    expect(sent).toHaveLength(2);
    expect(sent[1].idempotencyKey).toMatch(/^google-places-quota-/);
  });
});

describe("One more try in the background (11 Dec)", () => {
  /** A business whose first try was skipped (no city or phone), onboarding finished. */
  async function skippedEarlier(name: string, over: Record<string, unknown> = {}) {
    const b = await business(name, { about: "Boat trips daily" });
    await db.from("business_listings").insert({
      tenant_id: b.tenantId,
      catch_up_id: b.catchUpId,
      state: "skipped",
      skip_reason: "online_only",
      search_name: name,
      ...over,
    });
    await db
      .from("tenants")
      .update({ onboarding_done_at: new Date().toISOString() })
      .eq("id", b.tenantId);
    return b;
  }
  const setAbout = async (tenantId: string, about: string) => {
    const { data } = await db
      .from("social_accounts")
      .select("zernio_account_id")
      .eq("tenant_id", tenantId)
      .single();
    const z = data!.zernio_account_id;
    social.businessProfiles.set(z, { ...social.businessProfiles.get(z)!, about });
    social.accountCategories.set(z, { ...social.accountCategories.get(z)!, bio: about });
  };

  it("nothing new: no Google call; a city in the bio later: one strong match, facts to check", async () => {
    const places = new MockPlacesClient();
    social.accountPosts = [];
    const b = await skippedEarlier("Lapu Lapu Divers");
    const deps = { db, places, social: () => social };
    expect(await retryListingsWithNewInfo(deps, { tenantId: b.tenantId })).toEqual({
      checked: 1,
      retried: 0,
    });
    expect(places.searches).toEqual([]);
    // Looked at again only after a few hours.
    await setAbout(b.tenantId, "Dive trips daily\n📍 Cebu City");
    expect(await retryListingsWithNewInfo(deps, { tenantId: b.tenantId })).toEqual({
      checked: 0,
      retried: 0,
    });
    const later = { ...deps, now: new Date(Date.now() + 7 * 60 * 60 * 1000) };
    expect(await retryListingsWithNewInfo(later, { tenantId: b.tenantId })).toEqual({
      checked: 1,
      retried: 1,
    });
    // Name and city, no owner-area bias.
    expect(places.searches).toEqual(["Lapu Lapu Divers, Cebu City"]);
    expect(places.searchInputs[0].regionCode).toBeUndefined();
    const row = await listing(b.tenantId);
    expect(row).toMatchObject({
      state: "confirmed",
      place_id: null,
      answered_at: null,
      search_city: "Cebu City",
      text_searches: 1,
    });
    expect(row.retried_at).not.toBeNull();
    expect(row.google_until).not.toBeNull();
    // Business info's "to check" shows them (From Google); nothing is a fact until checked.
    expect(pendingGoogleFacts(row).map((f) => f.key)).toEqual(
      expect.arrayContaining(["hours", "address", "phone"]),
    );
    const { count } = await db
      .from("kb_entries")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", b.tenantId)
      .eq("found_source", "google_listing");
    expect(count).toBe(0);
    // No "Is this you?" anywhere.
    expect((await loadKnowFaster(db, b.tenantId, "instagram"))?.ask ?? null).toBeNull();
    const audit = await actions(b.tenantId);
    expect(audit.find((a) => a.action === "listing_retried")?.details).toMatchObject({
      reasons: ["city"],
      by: "name_city",
      result: "found",
      from: "skipped",
    });
    expect(JSON.stringify(audit)).not.toMatch(/Cebu|Lapu/);
    // Once: never again.
    await setAbout(b.tenantId, "📍 Mandaue City");
    const muchLater = { ...deps, now: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000) };
    expect(await retryListingsWithNewInfo(muchLater, { tenantId: b.tenantId })).toEqual({
      checked: 0,
      retried: 0,
    });
    expect(places.searches).toHaveLength(1);
  });

  it("a weaker match adds nothing", async () => {
    const places = new MockPlacesClient();
    social.accountPosts = [];
    const b = await skippedEarlier("Coral Cove Kayaks");
    await setAbout(b.tenantId, "📍 Cebu City");
    places.results.set("Coral Cove Kayaks, Cebu City", ["weak"]);
    const card = (await places.placeDetails(
      (await new MockPlacesClient().textSearch({ query: "Coral Cove Kayaks, Cebu City" }))[0],
    ))!;
    places.details.set("weak", { ...card, placeId: "weak", name: "Blue Lagoon Resort" });
    await retryListingsWithNewInfo({ db, places, social: () => social }, { tenantId: b.tenantId });
    const row = await listing(b.tenantId);
    expect(row).toMatchObject({ state: "not_found", candidates: [], pending_facts: [] });
    expect(row.retried_at).not.toBeNull();
    expect(pendingGoogleFacts(row)).toEqual([]);
  });

  it("not during setup, not after 14 days, not past the cap", async () => {
    const places = new MockPlacesClient();
    const deps = { db, places, social: () => social };
    const inSetup = await business("Setup Still Bakery", { about: "📍 Cebu City" });
    await db.from("business_listings").insert({
      tenant_id: inSetup.tenantId,
      state: "not_found",
      search_name: "Setup Still Bakery",
    });
    const old = await skippedEarlier("Old Try Bakery", {
      created_at: new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString(),
    });
    await setAbout(old.tenantId, "📍 Cebu City");
    const capped = await skippedEarlier("Capped Bakery", { text_searches: 2 });
    await setAbout(capped.tenantId, "📍 Cebu City");
    for (const t of [inSetup, old, capped]) {
      await retryListingsWithNewInfo(deps, { tenantId: t.tenantId });
    }
    expect(places.searches).toEqual([]);
  });
});

describe("The reading screen waits for the Google search (11 Dec)", () => {
  const secondsAgo = (s: number, from = Date.now()) => new Date(from - s * 1000).toISOString();
  /** The read is over: every message read and sorted, nothing left to draft. */
  const readDone = (catchUpId: string, sortedSecondsAgo = 30) =>
    db
      .from("catch_ups")
      .update({
        stage: "done",
        read_at: secondsAgo(sortedSecondsAgo + 5),
        sorted_at: secondsAgo(sortedSecondsAgo),
      })
      .eq("id", catchUpId);
  /** What the page's render and the poll both do: the progress, then the hold. */
  const serverScreen = async (tenantId: string, now: Date) => {
    const p = (await loadCatchUpProgress(db, tenantId, now))!;
    const { hold } = await loadReadingHold(db, tenantId, p.readyAt ?? null, now);
    return { p, hold };
  };

  it("holds while the search is on its way, on the server's clock; a reload holds the same", async () => {
    const b = await business("Harbour Rope Works", { about: "Ropes and knots" });
    await readDone(b.catchUpId);
    const t0 = new Date();
    // No listing row yet, right after connect: pending.
    const first = await serverScreen(b.tenantId, t0);
    expect(first.p.phase).toBe("ready");
    expect(first.p.readyAt).toBe(t0.toISOString());
    expect(first.hold).toBe("pending");
    expect(resultsGate({ readDone: true, questionOpen: false, listing: first.hold })).toBe(
      "holding",
    );
    // Searching (waiting for the posts): still pending. A reload 10 s later: the same moment
    // counts (ready_at isn't reset), the same screen as the poll.
    await db.from("business_listings").insert({
      tenant_id: b.tenantId,
      catch_up_id: b.catchUpId,
      waiting_posts_since: t0.toISOString(),
    });
    const at10 = new Date(t0.getTime() + 10_000);
    const reload = await serverScreen(b.tenantId, at10);
    const poll = await serverScreen(b.tenantId, at10);
    expect(reload.p.readyAt).toBe(t0.toISOString());
    expect(reload.hold).toBe("pending");
    expect(poll.hold).toBe(reload.hold);
    // 20 s after the read was done: move on, whatever the search does.
    const at20 = new Date(t0.getTime() + LISTING_WAIT_MS);
    expect((await serverScreen(b.tenantId, at20)).hold).toBe("go");
    expect(resultsGate({ readDone: true, questionOpen: false, listing: "go" })).toBe("results");
  });

  it("not_found ends the wait at once; asking holds it (and comes back after a reload)", async () => {
    const b = await business("Pier Nine Canvas", { about: "Sails" });
    await readDone(b.catchUpId);
    const now = new Date();
    await db
      .from("business_listings")
      .insert({ tenant_id: b.tenantId, catch_up_id: b.catchUpId, state: "not_found" });
    expect((await serverScreen(b.tenantId, now)).hold).toBe("go");
    await db.from("business_listings").update({ state: "asking" }).eq("tenant_id", b.tenantId);
    // Long after the 20 s: an unanswered Is this you? still holds the screen on a reload.
    const later = new Date(now.getTime() + 5 * 60_000);
    const { hold } = await serverScreen(b.tenantId, later);
    expect(hold).toBe("asking");
    expect(resultsGate({ readDone: true, questionOpen: false, listing: hold })).toBe("ready");
  });

  it("a search that ends within the wait asks", async () => {
    const places = new MockPlacesClient();
    const b = await business("Quay Street Bakery", { about: "Bread daily\n📍 Cebu City" });
    await db
      .from("catch_ups")
      .update({ ready_at: secondsAgo(5) })
      .eq("id", b.catchUpId);
    await findListingsAfterConnect({ db, places, social: () => social }, { tenantId: b.tenantId });
    expect((await listing(b.tenantId)).state).toBe("asking");
  });

  it("too late (the owner moved on): one strong match goes to Business info to check, no question", async () => {
    const places = new MockPlacesClient();
    const b = await business("Wharf Lane Bakery", { about: "Bread daily\n📍 Cebu City" });
    await db
      .from("catch_ups")
      .update({ ready_at: secondsAgo(30) })
      .eq("id", b.catchUpId);
    await findListingsAfterConnect({ db, places, social: () => social }, { tenantId: b.tenantId });
    const row = await listing(b.tenantId);
    expect(row).toMatchObject({ state: "confirmed", place_id: null, answered_at: null });
    expect(pendingGoogleFacts(row).map((f) => f.key)).toEqual(
      expect.arrayContaining(["hours", "address", "phone"]),
    );
    const view = await loadKnowFaster(db, b.tenantId, "instagram");
    expect(view?.ask ?? null).toBeNull();
    expect(view?.rows.find((r) => r.source === "google_listing")?.label).toBe("From Google");
    expect(
      (await actions(b.tenantId)).find((a) => a.action === "listing_searched")?.details,
    ).toMatchObject({ result: "found", late: true });
  });

  it("an Is this you? left unanswered is settled the same way by the job", async () => {
    const place = (await new MockPlacesClient().placeDetails(
      (await new MockPlacesClient().textSearch({ query: "Dock Road Deli, Cebu City" }))[0],
    ))!;
    const asking = async (name: string, cards: number, updatedSecondsAgo: number) => {
      const b = await business(name, { about: "Deli" });
      await db.from("business_listings").insert({
        tenant_id: b.tenantId,
        catch_up_id: b.catchUpId,
        state: "asking",
        candidates: Array.from({ length: cards }, (_, i) => ({ ...place, placeId: `p${i}` })),
        google_until: secondsAgo(-3600),
        updated_at: secondsAgo(updatedSecondsAgo),
      });
      return b;
    };
    const fresh = await asking("Dock Road Deli", 1, 60);
    const left = await asking("Dock Road Diner", 1, 31 * 60);
    const pick = await asking("Dock Road Cafe", 2, 31 * 60);
    const finished = await asking("Dock Road Bar", 1, 60);
    await db
      .from("tenants")
      .update({ onboarding_done_at: new Date().toISOString() })
      .eq("id", finished.tenantId);

    await settleUnansweredListings(db);
    // Still on the reading screen, maybe: kept.
    expect((await listing(fresh.tenantId)).state).toBe("asking");
    // Left for 30 minutes, or onboarding done: one strong match, to check (From Google).
    for (const b of [left, finished]) {
      const row = await listing(b.tenantId);
      expect(row).toMatchObject({ state: "confirmed", place_id: null, answered_at: null });
      expect(pendingGoogleFacts(row).length).toBeGreaterThan(0);
    }
    expect(
      (await actions(finished.tenantId)).find((a) => a.action === "listing_settled")?.details,
    ).toMatchObject({ result: "found", why: "onboarding_done" });
    // A pick of several isn't a single strong match: nothing kept.
    expect(await listing(pick.tenantId)).toMatchObject({
      state: "not_found",
      candidates: [],
      google_until: null,
    });
  });
});
