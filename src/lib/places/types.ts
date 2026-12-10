// Know the business faster (board RKnowFaster, approved 10 Dec): Google Places API (New), found
// by search with no Google login. Waggle only ever calls it through PlacesClient (like
// SocialProvider), so tests and local runs use the mock (PLACES_MODE=mock, rule 14).

/** One Google listing, as Place Details (New) gives it, normalised. Shown live, never stored. */
export interface PlaceDetails {
  placeId: string;
  name: string;
  address: string | null;
  /** nationalPhoneNumber, as Google writes it. */
  phone: string | null;
  website: string | null;
  types: string[];
  rating: number | null;
  ratingCount: number | null;
  dineIn: boolean | null;
  takeout: boolean | null;
  delivery: boolean | null;
  summary: string | null;
  /** regularOpeningHours.weekdayDescriptions, Monday first ("Monday: 7:00 AM – 8:00 PM"). */
  hours: string[];
}

export interface PlacesClient {
  /** Text Search (New), field mask `places.id` only (the free IDs-only SKU). Best match first. */
  textSearch(input: { query: string; regionCode?: string | null }): Promise<string[]>;
  /** Place Details (New) with only the fields the board shows. null: no such place any more. */
  placeDetails(placeId: string): Promise<PlaceDetails | null>;
}

export class PlacesError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = "PlacesError";
  }
}
