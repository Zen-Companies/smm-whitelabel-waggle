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
  /**
   * businessStatus (Place Details Pro field, read 11 Dec): OPERATIONAL, CLOSED_TEMPORARILY or
   * CLOSED_PERMANENTLY. Missing when Google doesn't say (and on listings held before 11 Dec).
   */
  businessStatus?: BusinessStatus | null;
}

export type BusinessStatus = "OPERATIONAL" | "CLOSED_TEMPORARILY" | "CLOSED_PERMANENTLY";

/**
 * Text Search (New)'s `locationBias` (read 11 Dec): a rectangle viewport (low and high corners)
 * or a circle (center and a radius in meters, 0 to 50000).
 */
export type LocationBias =
  | {
      rectangle: {
        low: { latitude: number; longitude: number };
        high: { latitude: number; longitude: number };
      };
    }
  | { circle: { center: { latitude: number; longitude: number }; radius: number } };

export interface TextSearchInput {
  query: string;
  /** Two-letter CLDR region; formats the answer and "can also have a bias effect". */
  regionCode?: string | null;
  /** Prefers places in this area (results outside it can still come back). */
  locationBias?: LocationBias | null;
}

export interface PlacesClient {
  /** Text Search (New), field mask `places.id` only (the free IDs-only SKU). Best match first. */
  textSearch(input: TextSearchInput): Promise<string[]>;
  /** Place Details (New) with only the fields the board shows. null: no such place any more. */
  placeDetails(placeId: string): Promise<PlaceDetails | null>;
}

/**
 * Google problems staff must fix (11 Dec): the key is wrong or not allowed (auth), the
 * per-minute quota is hit (quota), or the project's daily cap is reached (daily_cap).
 */
export type PlacesTrouble = "auth" | "quota" | "daily_cap";

export class PlacesError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    readonly trouble: PlacesTrouble | null = null,
  ) {
    super(message);
    this.name = "PlacesError";
  }
}
