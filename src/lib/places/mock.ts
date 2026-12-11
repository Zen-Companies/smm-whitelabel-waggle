import type { PlaceDetails, PlacesClient, TextSearchInput } from "./types";

// PLACES_MODE=mock (default under Vitest): no Google calls (rule 14). The search answers with a
// listing built from the query itself ("<name>, <city>"), so a local run with any business shows
// "Is this you?"; a query with "nowhere" in it finds nothing (lanes 2 and 3). Tests can set exact
// results with `results` and `details`.

const enc = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const dec = (s: string) => Buffer.from(s, "base64url").toString("utf8");

function fromQuery(placeId: string, query: string, other: boolean): PlaceDetails {
  const at = query.lastIndexOf(",");
  const name = (at > 0 ? query.slice(0, at) : query).trim() || "Your business";
  const city = at > 0 ? query.slice(at + 1).trim() : "Springfield";
  return {
    placeId,
    name: other ? `${name.split(/\s+/)[0]} Corner Shop` : name,
    address: other ? "88 Other Road, Elsewhere" : `12 Gorordo Ave, Lahug, ${city}`,
    phone: other ? "0918 000 1111" : "0917 555 0142",
    website: other ? null : "https://example.com",
    types: ["bakery", "store"],
    rating: other ? 3.9 : 4.7,
    ratingCount: other ? 12 : 212,
    dineIn: !other,
    takeout: true,
    delivery: false,
    summary: null,
    hours: [
      "Monday: 7:00 AM – 8:00 PM",
      "Tuesday: 7:00 AM – 8:00 PM",
      "Wednesday: 7:00 AM – 8:00 PM",
      "Thursday: 7:00 AM – 8:00 PM",
      "Friday: 7:00 AM – 8:00 PM",
      "Saturday: 7:00 AM – 8:00 PM",
      "Sunday: 7:00 AM – 2:00 PM",
    ],
  };
}

export class MockPlacesClient implements PlacesClient {
  searches: string[] = [];
  /** Every search as asked (query, region and area), in order. */
  searchInputs: TextSearchInput[] = [];
  detailsCalls: string[] = [];
  /** Tests: query → ids. */
  readonly results = new Map<string, string[]>();
  /** Tests: id → details. */
  readonly details = new Map<string, PlaceDetails | null>();

  async textSearch(input: TextSearchInput): Promise<string[]> {
    const { query } = input;
    this.searches.push(query);
    this.searchInputs.push(input);
    const set = this.results.get(query);
    if (set) return set;
    if (/nowhere/i.test(query)) return [];
    return [`mock_${enc(query)}`, `mockb_${enc(query)}`];
  }

  async placeDetails(placeId: string): Promise<PlaceDetails | null> {
    this.detailsCalls.push(placeId);
    if (this.details.has(placeId)) return this.details.get(placeId) ?? null;
    const m = /^mock(b?)_(.+)$/.exec(placeId);
    if (!m) return null;
    return fromQuery(placeId, dec(m[2]), m[1] === "b");
  }
}
