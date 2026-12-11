import { describe, expect, it, vi } from "vitest";
import {
  createGooglePlacesClient,
  DETAILS_FIELD_MASK,
  placesTrouble,
  toPlaceDetails,
} from "./google";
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
  it("sends the region and the area bias as the docs name them; a bad box is left out", async () => {
    const fetch = vi.fn(async () => json({ places: [] }));
    const client = createGooglePlacesClient({ apiKey: "k", fetch });
    const area = {
      rectangle: {
        low: { latitude: 24.4, longitude: -87.7 },
        high: { latitude: 47.5, longitude: -66.9 },
      },
    };
    await client.textSearch({ query: "Zen Marine Charters", regionCode: "US", locationBias: area });
    const sent = JSON.parse(
      (fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(sent).toEqual({
      textQuery: "Zen Marine Charters",
      pageSize: 5,
      regionCode: "US",
      locationBias: area,
    });
    await client.textSearch({
      query: "x",
      regionCode: "USA",
      locationBias: {
        rectangle: {
          low: { latitude: 50, longitude: 0 },
          high: { latitude: 40, longitude: 1 },
        },
      },
    });
    const second = JSON.parse(
      (fetch.mock.calls[1] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(second).toEqual({ textQuery: "x", pageSize: 5 });
    await client.textSearch({
      query: "y",
      locationBias: { circle: { center: { latitude: 10, longitude: 20 }, radius: 90_000 } },
    });
    const third = JSON.parse(
      (fetch.mock.calls[2] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(third.locationBias).toBeUndefined();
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
  it("businessStatus: asked for, read, and an unknown value is none (11 Dec)", () => {
    expect(DETAILS_FIELD_MASK.split(",")).toContain("businessStatus");
    expect(
      toPlaceDetails({ ...google, businessStatus: "CLOSED_PERMANENTLY" })?.businessStatus,
    ).toBe("CLOSED_PERMANENTLY");
    expect(
      toPlaceDetails({ ...google, businessStatus: "SOMETHING_NEW" })?.businessStatus,
    ).toBeNull();
    expect(toPlaceDetails(google)?.businessStatus).toBeNull();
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
    await m.textSearch({ query: "Zen Marine Charters", regionCode: "US" });
    expect(m.searchInputs.at(-1)).toEqual({ query: "Zen Marine Charters", regionCode: "US" });
  });
});

describe("placesTrouble (staff alerts, 11 Dec)", () => {
  const google = (code: number, status: string, reason: string, extra = "") =>
    JSON.stringify({
      error: { code, status, message: `x ${extra}`, details: [{ reason, metadata: { extra } }] },
    });

  it("a refused key, a disabled API or billing off: auth", () => {
    expect(placesTrouble(400, google(400, "INVALID_ARGUMENT", "API_KEY_INVALID"))).toBe("auth");
    expect(placesTrouble(403, google(403, "PERMISSION_DENIED", "SERVICE_DISABLED"))).toBe("auth");
    expect(placesTrouble(403, google(403, "PERMISSION_DENIED", "BILLING_DISABLED"))).toBe("auth");
    expect(placesTrouble(401, "")).toBe("auth");
  });

  it("429: the daily cap when the limit is per day, otherwise quota", () => {
    expect(
      placesTrouble(
        429,
        google(
          429,
          "RESOURCE_EXHAUSTED",
          "RATE_LIMIT_EXCEEDED",
          "SearchTextRequestsPerDayPerProject",
        ),
      ),
    ).toBe("daily_cap");
    expect(
      placesTrouble(
        429,
        google(
          429,
          "RESOURCE_EXHAUSTED",
          "RATE_LIMIT_EXCEEDED",
          "SearchTextRequestsPerMinutePerProject",
        ),
      ),
    ).toBe("quota");
  });

  it("a server error or a bad request isn't staff's to fix: none", () => {
    expect(placesTrouble(500, "")).toBeNull();
    expect(placesTrouble(400, google(400, "INVALID_ARGUMENT", "BAD_REQUEST"))).toBeNull();
  });

  it("the client throws it with the kind, and never Google's body", async () => {
    const body = google(403, "PERMISSION_DENIED", "API_KEY_INVALID");
    const client = createGooglePlacesClient({
      apiKey: "k",
      fetch: async () => new Response(body, { status: 403 }),
    });
    const err = await client.textSearch({ query: "Zen Marine Charters, Miami" }).catch((e) => e);
    expect(err).toBeInstanceOf(PlacesError);
    expect(err).toMatchObject({ status: 403, trouble: "auth" });
    expect(String(err.message)).not.toMatch(/Zen|PERMISSION/);
  });
});
