import "server-only";
import { createGooglePlacesClient } from "./google";
import { MockPlacesClient } from "./mock";
import { resolvePlacesMode } from "./mode";
import type { PlacesClient } from "./types";

export {
  createGooglePlacesClient,
  DETAILS_FIELD_MASK,
  locationBiasSchema,
  placeIdSchema,
  placesTrouble,
  toPlaceDetails,
} from "./google";
export { MockPlacesClient } from "./mock";
export { resolvePlacesMode, type PlacesMode } from "./mode";
export {
  PlacesError,
  type PlacesTrouble,
  type BusinessStatus,
  type LocationBias,
  type PlaceDetails,
  type PlacesClient,
  type TextSearchInput,
} from "./types";

// On globalThis so `next dev`'s server bundles share one mock.
const g = globalThis as { __placesMock?: MockPlacesClient };

/**
 * Google Places, the mock, or null when there is no GOOGLE_PLACES_API_KEY (the Google part is
 * skipped and everything else works). Read on every call, like getSocialProvider.
 */
export function getPlacesClient(): PlacesClient | null {
  const mode = resolvePlacesMode(process.env);
  if (mode === "off") return null;
  if (mode === "mock") return (g.__placesMock ??= new MockPlacesClient());
  return createGooglePlacesClient({ apiKey: process.env.GOOGLE_PLACES_API_KEY!.trim() });
}
