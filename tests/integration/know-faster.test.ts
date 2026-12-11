import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadKnowFaster } from "@/features/knowledge-base/know-faster-data";
import {
  answerListing,
  checkGoogleFact,
  dropOldGoogleDetails,
  findListingsAfterConnect,
  pendingGoogleFacts,
  searchListingAgain,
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
import { MockPlacesClient } from "@/lib/places/mock";
import { MockSocialProvider } from "@/lib/social/mock";
import { EMPTY_ACCOUNT_PROFILE, type AccountProfile } from "@/lib/social/types";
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
    const { error } = await db.from("catch_ups").insert({
      tenant_id: tenantId,
      social_account_id: account!.id,
      zernio_account_id: zernio,
      platform,
      account_key: `${platform}:@${randomUUID().slice(0, 8)}`,
      handle: "brand",
    });
    if (error) throw error;
    return { tenantId, userId };
  }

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
    expect(places.searches).toEqual([]);
    expect(await listing(b.tenantId)).toMatchObject({
      state: "skipped",
      skip_reason: "online_only",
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
    await findListingsAfterConnect({ db, places, social: () => social }, { tenantId: b.tenantId });
    expect(places.searches).toEqual([]);
    expect(await listing(b.tenantId)).toMatchObject({
      state: "skipped",
      skip_reason: "online_only",
    });
  });
});
