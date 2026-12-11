import { COUNTRIES } from "@/lib/phone";
import type { LocationBias } from "@/lib/places/types";

// Know the business faster, name-only search (owner, 11 Dec): when Waggle has a name but no city
// or phone, the search is biased to the owner's area, from what Waggle already knows: the owner's
// phone country (user_contact) first, then the device time zone (connect_attempts.client). Pure.
//
// Google (Text Search (New), read 11 Dec, developers.google.com/maps/documentation/places/
// web-service/text-search): `regionCode` is "the region code used to format the response,
// specified as a two-character CLDR code value. This parameter can also have a bias effect on the
// search results"; `locationBias.rectangle` is "a latitude-longitude viewport, represented as two
// diagonally opposite low and high points" (latitude -90..90, longitude -180..180, not empty).

export interface SearchBias {
  /** Two-letter CLDR region (ISO 3166-1 alpha-2), upper case. */
  regionCode: string | null;
  locationBias: LocationBias | null;
  /** Where the region came from (audit, no personal data). */
  from: "phone" | "timezone" | null;
}

const rect = (south: number, west: number, north: number, east: number): LocationBias => ({
  rectangle: {
    low: { latitude: south, longitude: west },
    high: { latitude: north, longitude: east },
  },
});

interface Zone {
  country: string;
  /** A rough box for zones that are only part of a big country. */
  area?: LocationBias;
}

/**
 * Time zones owners sign up from (lib/phone's countries), with a rough box for the zones that
 * split the US, Canada and Australia. A zone not listed gives nothing.
 */
const ZONES: Record<string, Zone> = {
  "America/New_York": { country: "US", area: rect(24.4, -87.7, 47.5, -66.9) },
  "America/Detroit": { country: "US", area: rect(41.7, -90.5, 48.3, -82.1) },
  "America/Indiana/Indianapolis": { country: "US", area: rect(37.7, -88.1, 41.8, -84.8) },
  "America/Kentucky/Louisville": { country: "US", area: rect(36.5, -89.6, 39.2, -81.9) },
  "America/Chicago": { country: "US", area: rect(25.8, -104.1, 49.4, -82.3) },
  "America/Denver": { country: "US", area: rect(31.3, -117.3, 49.0, -100.0) },
  "America/Boise": { country: "US", area: rect(41.9, -117.3, 49.0, -111.0) },
  "America/Phoenix": { country: "US", area: rect(31.3, -114.9, 37.0, -109.0) },
  "America/Los_Angeles": { country: "US", area: rect(32.5, -124.8, 49.0, -114.0) },
  "America/Anchorage": { country: "US", area: rect(51.2, -179.2, 71.4, -129.9) },
  "Pacific/Honolulu": { country: "US", area: rect(18.9, -160.3, 22.3, -154.8) },
  "America/Puerto_Rico": { country: "PR" },
  "America/Toronto": { country: "CA", area: rect(41.7, -95.2, 62.6, -57.1) },
  "America/Vancouver": { country: "CA", area: rect(48.2, -139.1, 60.0, -114.0) },
  "America/Edmonton": { country: "CA", area: rect(49.0, -120.0, 60.0, -110.0) },
  "America/Winnipeg": { country: "CA", area: rect(49.0, -102.0, 60.0, -88.9) },
  "America/Halifax": { country: "CA", area: rect(43.4, -66.4, 47.1, -59.7) },
  "America/Mexico_City": { country: "MX" },
  "America/Sao_Paulo": { country: "BR" },
  "Europe/London": { country: "GB" },
  "Europe/Dublin": { country: "IE" },
  "Europe/Berlin": { country: "DE" },
  "Europe/Paris": { country: "FR" },
  "Europe/Madrid": { country: "ES" },
  "Europe/Rome": { country: "IT" },
  "Europe/Amsterdam": { country: "NL" },
  "Asia/Manila": { country: "PH" },
  "Asia/Singapore": { country: "SG" },
  "Asia/Kuala_Lumpur": { country: "MY" },
  "Asia/Kolkata": { country: "IN" },
  "Asia/Calcutta": { country: "IN" },
  "Asia/Dubai": { country: "AE" },
  "Africa/Johannesburg": { country: "ZA" },
  "Australia/Sydney": { country: "AU", area: rect(-37.6, 140.9, -28.1, 153.7) },
  "Australia/Melbourne": { country: "AU", area: rect(-39.2, 140.9, -33.9, 150.0) },
  "Australia/Brisbane": { country: "AU", area: rect(-29.2, 137.9, -10.6, 153.6) },
  "Australia/Adelaide": { country: "AU", area: rect(-38.1, 129.0, -26.0, 141.0) },
  "Australia/Perth": { country: "AU", area: rect(-35.2, 112.9, -13.7, 129.0) },
  "Pacific/Auckland": { country: "NZ" },
};

const REGION = /^[A-Z]{2}$/;

/** The country a number's calling code names, when only one of Waggle's countries has it. */
export function countryFromPhone(phone: string | null | undefined): string | null {
  const digits = phone?.replace(/[^\d+]/g, "") ?? "";
  if (!digits.startsWith("+")) return null;
  const n = digits.slice(1);
  const hits = COUNTRIES.filter((c) => n.startsWith(c.dial));
  const longest = Math.max(0, ...hits.map((c) => c.dial.length));
  const best = hits.filter((c) => c.dial.length === longest);
  // +1 is the US, Canada and Puerto Rico: no single country.
  return best.length === 1 ? best[0].code : null;
}

/** The time zone's country and rough area, or null for a zone Waggle doesn't know. */
export function zoneOf(timezone: string | null | undefined): Zone | null {
  return (timezone && ZONES[timezone]) || null;
}

/**
 * Pure: the bias for a name-only search. The phone country wins (the owner chose it); the time
 * zone gives the region only when there is no phone country, and its area only when its country
 * is the region (a US number with a phone set to Manila time gets the US, no area).
 */
export function pickSearchBias(input: {
  phoneCountry: string | null | undefined;
  phone: string | null | undefined;
  timezone: string | null | undefined;
}): SearchBias {
  const typed = input.phoneCountry?.trim().toUpperCase() ?? "";
  const fromPhone = REGION.test(typed) ? typed : countryFromPhone(input.phone);
  const zone = zoneOf(input.timezone);
  const regionCode = fromPhone ?? zone?.country ?? null;
  return {
    regionCode,
    locationBias: zone && zone.country === regionCode ? (zone.area ?? null) : null,
    from: fromPhone ? "phone" : zone ? "timezone" : null,
  };
}

/**
 * Pure: the bias a search sends (staging, 11 Dec). Only a name-only search is steered to the
 * owner's area. A search with a city ("Zen Marine Charters, Miami") carries the place in the
 * query: the owner's phone or time zone country would pull it to the wrong country when the owner
 * lives elsewhere (a Philippine phone, a business in Florida). A search by the business's own
 * phone sends no bias either: the number is in the query.
 */
export function biasForSearch(
  by: "name_city" | "name_phone" | "name_only",
  ownerArea: SearchBias | null,
): SearchBias | null {
  if (by !== "name_only" || !ownerArea?.regionCode) return null;
  return ownerArea;
}

/** Pure: what the audit row says about the bias sent; null when none was. */
export function biasAudit(bias: SearchBias | null): {
  region: string | null;
  regionFrom: SearchBias["from"];
  area: boolean;
} {
  return {
    region: bias?.regionCode ?? null,
    regionFrom: bias?.regionCode ? bias.from : null,
    area: !!bias?.locationBias,
  };
}
