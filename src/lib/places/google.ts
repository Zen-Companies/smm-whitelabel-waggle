import { z } from "zod";
import {
  PlacesError,
  type BusinessStatus,
  type PlaceDetails,
  type PlacesClient,
  type PlacesTrouble,
} from "./types";

// Google Places API (New), read 10 Dec:
// - Text Search (New): POST https://places.googleapis.com/v1/places:searchText, body
//   { textQuery, pageSize }, headers X-Goog-Api-Key and X-Goog-FieldMask: places.id
//   ("Text Search Essentials ID Only SKU", no charge).
//   developers.google.com/maps/documentation/places/web-service/text-search
//   Read 11 Dec: `regionCode` ("two-character CLDR code value … can also have a bias effect on
//   the search results") and `locationBias` ({ rectangle: { low, high } } with latitude and
//   longitude, or { circle: { center, radius } }, radius 0.0 to 50000.0 meters).
// - Place Details (New): GET https://places.googleapis.com/v1/places/PLACE_ID with
//   X-Goog-FieldMask: a comma list, no "places." prefix, no spaces.
//   developers.google.com/maps/documentation/places/web-service/place-details
//   Field shapes: …/places/web-service/reference/rest/v1/places
// The key is sent in a header, never in a URL, and never logged.

const BASE = "https://places.googleapis.com/v1";
const TIMEOUT_MS = 5_000;
/**
 * Only the fields the board's card and Business info use (Enterprise + Atmosphere tier). A call
 * is billed at its highest field's tier (developers.google.com/maps/documentation/places/
 * web-service/data-fields, read 11 Dec), so businessStatus (Pro) costs nothing more.
 */
export const DETAILS_FIELD_MASK = [
  "id",
  "displayName",
  "formattedAddress",
  "regularOpeningHours",
  "nationalPhoneNumber",
  "websiteUri",
  "types",
  "rating",
  "userRatingCount",
  "dineIn",
  "takeout",
  "delivery",
  "editorialSummary",
  "businessStatus",
].join(",");
/** How many ids one search asks for: Waggle details 2 at most anyway. */
export const SEARCH_PAGE_SIZE = 5;

/** A place id is opaque but URL-safe; anything else never reaches the path. */
export const placeIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,300}$/);

const latLng = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
/** The bias is checked before it's sent: Google errors on an empty or out-of-range box. */
export const locationBiasSchema = z.union([
  z
    .object({ rectangle: z.object({ low: latLng, high: latLng }).strict() })
    .strict()
    .refine((b) => b.rectangle.low.latitude < b.rectangle.high.latitude, "empty box"),
  z
    .object({
      circle: z.object({ center: latLng, radius: z.number().min(0).max(50_000) }).strict(),
    })
    .strict(),
]);

const searchSchema = z.object({
  places: z.array(z.object({ id: placeIdSchema })).optional(),
});

const localized = z.object({ text: z.string().max(500) }).partial();

const detailsSchema = z.object({
  id: placeIdSchema,
  displayName: localized.optional(),
  formattedAddress: z.string().max(500).optional(),
  regularOpeningHours: z
    .object({ weekdayDescriptions: z.array(z.string().max(200)).max(7).optional() })
    .optional(),
  nationalPhoneNumber: z.string().max(60).optional(),
  websiteUri: z.string().max(1000).optional(),
  types: z.array(z.string().max(80)).max(50).optional(),
  rating: z.number().min(0).max(5).optional(),
  userRatingCount: z.number().int().min(0).optional(),
  dineIn: z.boolean().optional(),
  takeout: z.boolean().optional(),
  delivery: z.boolean().optional(),
  editorialSummary: localized.optional(),
  // An unknown status reads as none, never as a parse failure.
  businessStatus: z.string().max(40).optional(),
});

const STATUSES = new Set<BusinessStatus>([
  "OPERATIONAL",
  "CLOSED_TEMPORARILY",
  "CLOSED_PERMANENTLY",
]);

type Fetch = typeof fetch;

/**
 * Pure: what a failed Google call means for staff (11 Dec), from its status and error body
 * (Google's error model: { error: { code, status, message, details: [{ reason, metadata }] } }).
 * 401/403 and an invalid key: auth (wrong key, API not enabled, billing off). 429 or
 * RESOURCE_EXHAUSTED: daily_cap when the limit is a per-day one, otherwise quota. Anything else
 * (a 5xx, a timeout) is null: no alert.
 */
export function placesTrouble(status: number, body: string): PlacesTrouble | null {
  const text = body.slice(0, 4000);
  if (status === 401 || status === 403 || /API_KEY_INVALID|API_KEY_EXPIRED/.test(text)) {
    return "auth";
  }
  if (status === 429 || /RESOURCE_EXHAUSTED/.test(text)) {
    return /per[\s_-]?day|PerDay|daily/i.test(text) ? "daily_cap" : "quota";
  }
  return null;
}

/** A failed call as a PlacesError; Google's body is read for its kind, never kept or logged. */
async function failure(res: Response, what: string): Promise<PlacesError> {
  const body = await res.text().catch(() => "");
  return new PlacesError(`${what} failed`, res.status, placesTrouble(res.status, body));
}

/** Google's answer as our PlaceDetails, or null when it has no name to show. */
export function toPlaceDetails(json: unknown): PlaceDetails | null {
  const parsed = detailsSchema.safeParse(json);
  if (!parsed.success) throw new PlacesError("place details did not parse");
  const d = parsed.data;
  const name = d.displayName?.text?.trim();
  if (!name) return null;
  const website = d.websiteUri && /^https?:\/\//i.test(d.websiteUri) ? d.websiteUri : null;
  return {
    placeId: d.id,
    name,
    address: d.formattedAddress?.trim() || null,
    phone: d.nationalPhoneNumber?.trim() || null,
    website,
    types: d.types ?? [],
    rating: d.rating ?? null,
    ratingCount: d.userRatingCount ?? null,
    dineIn: d.dineIn ?? null,
    takeout: d.takeout ?? null,
    delivery: d.delivery ?? null,
    summary: d.editorialSummary?.text?.trim() || null,
    hours: d.regularOpeningHours?.weekdayDescriptions ?? [],
    businessStatus: STATUSES.has(d.businessStatus as BusinessStatus)
      ? (d.businessStatus as BusinessStatus)
      : null,
  };
}

export function createGooglePlacesClient(opts: { apiKey: string; fetch?: Fetch }): PlacesClient {
  const doFetch = opts.fetch ?? fetch;
  const headers = (mask: string) => ({
    "Content-Type": "application/json",
    "X-Goog-Api-Key": opts.apiKey,
    "X-Goog-FieldMask": mask,
  });
  return {
    async textSearch({ query, regionCode, locationBias }) {
      const body: Record<string, unknown> = {
        textQuery: query.slice(0, 200),
        pageSize: SEARCH_PAGE_SIZE,
      };
      if (regionCode && /^[A-Za-z]{2}$/.test(regionCode)) body.regionCode = regionCode;
      if (locationBias) {
        const bias = locationBiasSchema.safeParse(locationBias);
        if (bias.success) body.locationBias = bias.data;
      }
      const res = await doFetch(`${BASE}/places:searchText`, {
        method: "POST",
        headers: headers("places.id"),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw await failure(res, "text search");
      const parsed = searchSchema.safeParse(await res.json());
      if (!parsed.success) throw new PlacesError("text search did not parse");
      return (parsed.data.places ?? []).map((p) => p.id);
    },
    async placeDetails(placeId) {
      const id = placeIdSchema.parse(placeId);
      const res = await doFetch(`${BASE}/places/${id}`, {
        method: "GET",
        headers: headers(DETAILS_FIELD_MASK),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status === 404) return null;
      if (!res.ok) throw await failure(res, "place details");
      return toPlaceDetails(await res.json());
    },
  };
}
