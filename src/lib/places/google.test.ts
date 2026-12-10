import { describe, expect, it, vi } from "vitest";
import { createGooglePlacesClient, DETAILS_FIELD_MASK, toPlaceDetails } from "./google";
import { MockPlacesClient } from "./mock";
import { resolvePlacesMode } from "./mode";
import { PlacesError } from "./types";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Text Search (New)", () => {
  it("asks for ids only, with the key in a header", async () => {
    const fetch = vi.fn(async () => json({ places: [{ id: "ChIJa" }, { id: "ChIJb" }] }));
    const client = createGooglePlacesClient({ apiKey: "k-123", fetch });
    expect(await client.textSearch({ query: "Sunny Side Bakery, Cebu City" })).toEqual([
      "ChIJa",
      "ChIJb",
    ]);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://places.googleapis.com/v1/places:searchText");
    expect(url).not.toContain("k-123");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers["X-Goog-FieldMask"]).toBe("places.id");
    expect(headers["X-Goog-Api-Key"]).toBe("k-123");
    expect(JSON.parse(init.body as string)).toEqual({
      textQuery: "Sunny Side Bakery, Cebu City",
      pageSize: 5,
    });
  });
  it("no places: an empty list", async () => {
    const client = createGooglePlacesClient({ apiKey: "k", fetch: async () => json({}) });
    expect(await client.textSearch({ query: "x" })).toEqual([]);
  });
  it("an error status or a bad id throws", async () => {
    const bad = createGooglePlacesClient({ apiKey: "k", fetch: async () => json({}, 403) });
    await expect(bad.textSearch({ query: "x" })).rejects.toBeInstanceOf(PlacesError);
    const odd = createGooglePlacesClient({
      apiKey: "k",
      fetch: async () => json({ places: [{ id: "../../etc" }] }),
    });
    await expect(odd.textSearch({ query: "x" })).rejects.toBeInstanceOf(PlacesError);
  });
});

describe("Place Details (New)", () => {
  const google = {
    id: "ChIJa",
    displayName: { text: "Sunny Side Bakery", languageCode: "en" },
    formattedAddress: "12 Gorordo Ave, Lahug, Cebu City",
    regularOpeningHours: { openNow: true, weekdayDescriptions: ["Monday: 7:00 AM – 8:00 PM"] },
    nationalPhoneNumber: "0917 555 0142",
    websiteUri: "https://sunnysidebakery.ph/",
    types: ["bakery"],
    rating: 4.7,
    userRatingCount: 212,
    takeout: true,
    editorialSummary: { text: "Bakery" },
  };
  it("asks for only the board's fields and maps them", async () => {
    const fetch = vi.fn(async () => json(google));
    const client = createGooglePlacesClient({ apiKey: "k", fetch });
    const d = await client.placeDetails("ChIJa");
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://places.googleapis.com/v1/places/ChIJa");
    expect((init.headers as Record<string, string>)["X-Goog-FieldMask"]).toBe(DETAILS_FIELD_MASK);
    expect(DETAILS_FIELD_MASK).not.toMatch(/\s|photos|reviews/);
    expect(d).toMatchObject({
      placeId: "ChIJa",
      name: "Sunny Side Bakery",
      phone: "0917 555 0142",
      takeout: true,
      dineIn: null,
      hours: ["Monday: 7:00 AM – 8:00 PM"],
    });
  });
  it("404 is null; a place id that isn't one never reaches the URL", async () => {
    const fetch = vi.fn(async () => json({}, 404));
    const client = createGooglePlacesClient({ apiKey: "k", fetch });
    expect(await client.placeDetails("ChIJa")).toBeNull();
    await expect(client.placeDetails("a/../b")).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("drops a website that isn't http(s), and a place with no name", () => {
    expect(toPlaceDetails({ ...google, websiteUri: "javascript:alert(1)" })?.website).toBeNull();
    expect(toPlaceDetails({ id: "ChIJa" })).toBeNull();
  });
});

describe("resolvePlacesMode", () => {
  it("mock under Vitest, live with a key, off without one", () => {
    expect(resolvePlacesMode({ VITEST: "true" })).toBe("mock");
    expect(resolvePlacesMode({ GOOGLE_PLACES_API_KEY: "k" })).toBe("live");
    expect(resolvePlacesMode({})).toBe("off");
    expect(resolvePlacesMode({ PLACES_MODE: "live" })).toBe("off");
    expect(resolvePlacesMode({ PLACES_MODE: "mock" })).toBe("mock");
  });
  it("refuses mock in production and odd values", () => {
    expect(() => resolvePlacesMode({ PLACES_MODE: "mock", VERCEL_ENV: "production" })).toThrow();
    expect(() => resolvePlacesMode({ PLACES_MODE: "yes" })).toThrow();
  });
});

describe("MockPlacesClient", () => {
  it("finds the business it was asked for, and nothing for nowhere", async () => {
    const m = new MockPlacesClient();
    const ids = await m.textSearch({ query: "Sunny Side Bakery, Cebu City" });
    expect(ids).toHaveLength(2);
    const d = await m.placeDetails(ids[0]);
    expect(d?.name).toBe("Sunny Side Bakery");
    expect(d?.address).toContain("Cebu City");
    expect(await m.textSearch({ query: "Bea's Nails, nowhere" })).toEqual([]);
  });
});
