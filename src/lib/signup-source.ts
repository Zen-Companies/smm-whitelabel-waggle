// Where a sign-up came from (14 Dec): the first tagged link's utm_*, the ad click ids and the page
// they landed on, kept in a cookie by the proxy until the account exists, then stored once in
// signup_sources. That row joins to billing, so a paying customer can be traced to the ad.
// The older `waggle_utm` cookie (lib/crm/utm.ts) still feeds HighLevel, unchanged. Pure, no I/O.

import { parseUtmCookie, utmFromParams, type Utm } from "@/lib/crm/utm";

/** The cookie holding the first visit (same life as the campaign cookie: UTM_COOKIE_MAX_AGE). */
export const ARRIVAL_COOKIE = "waggle_arrival";
/** gowaggle.ai adds this to its sign-up links: the path of the first page seen there. */
export const LANDING_PARAM = "lp";

export interface Arrival extends Utm {
  /** Google's ad click id. */
  gclid?: string;
  /** Meta's click id. Facebook and Instagram add it to every outside link, not only to ads. */
  fbclid?: string;
  landing_path?: string;
}

const CLICK_ID = /^[A-Za-z0-9._-]{1,500}$/;
const LANDING_PATH = /^\/[\w/-]{0,199}$/;

export const isClickId = (v: unknown): v is string => typeof v === "string" && CLICK_ID.test(v);
export const isLandingPath = (v: unknown): v is string =>
  typeof v === "string" && LANDING_PATH.test(v);

/**
 * Whether a visit says which link brought them. A bare fbclid or landing path doesn't: it is kept
 * until a tagged visit replaces it, so a shared post never hides the ad that came after it.
 */
const namesItsLink = (a: Arrival): boolean =>
  !!(a.utm_source || a.utm_medium || a.utm_campaign || a.utm_content || a.ref_code || a.gclid);

/** The visit described by a link into the app, or null when it carries nothing. */
export function arrivalFromUrl(url: {
  pathname: string;
  searchParams: URLSearchParams;
}): Arrival | null {
  const { pathname, searchParams } = url;
  const out: Arrival = { ...utmFromParams(searchParams) };
  for (const key of ["gclid", "fbclid"] as const) {
    const v = searchParams.get(key);
    if (isClickId(v)) out[key] = v;
  }
  const landed = searchParams.get(LANDING_PARAM);
  if (isLandingPath(landed)) {
    out.landing_path = landed;
  } else if (Object.keys(out).length) {
    // Straight into the app. The first part only: what follows can be an id or a token.
    const first = `/${pathname.split("/")[1] ?? ""}`;
    if (isLandingPath(first)) out.landing_path = first;
  }
  return Object.keys(out).length ? out : null;
}

/** The cookie's visit, or null when it's missing or not ours. */
export function parseArrivalCookie(raw: string | undefined | null): Arrival | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const { gclid, fbclid, landing_path } = v as Record<string, unknown>;
  const out: Arrival = {
    ...parseUtmCookie(raw),
    ...(isClickId(gclid) ? { gclid } : {}),
    ...(isClickId(fbclid) ? { fbclid } : {}),
    ...(isLandingPath(landing_path) ? { landing_path } : {}),
  };
  return Object.keys(out).length ? out : null;
}

/** Someone who said no to ad tracking: their ad click ids are never kept. */
export function withoutClickIds(arrival: Arrival): Arrival {
  const out = { ...arrival };
  delete out.gclid;
  delete out.fbclid;
  return out;
}

/** What this browser has already: the new cookie, else the campaign cookie from before it existed. */
export function savedArrival(
  arrivalCookie: string | undefined,
  utmCookie: string | undefined,
): Arrival | null {
  return parseArrivalCookie(arrivalCookie) ?? parseUtmCookie(utmCookie);
}

/** The visit to save now, or null to leave the cookie alone. The first one that names its link wins. */
export function arrivalToSave(
  visit: Arrival | null,
  saved: Arrival | null,
  optedOut: boolean,
): Arrival | null {
  const clean = visit && optedOut ? withoutClickIds(visit) : visit;
  if (!clean || !Object.keys(clean).length) return null;
  if (!saved) return clean;
  return !namesItsLink(saved) && namesItsLink(clean) ? clean : null;
}

/** The signup_sources row. Nothing known is still a row: "no tags" is not "not recorded". */
export function signupSourceRow(userId: string, arrival: Arrival | null, optedOut: boolean) {
  const a = (arrival && optedOut ? withoutClickIds(arrival) : arrival) ?? {};
  return {
    user_id: userId,
    utm_source: a.utm_source ?? null,
    utm_medium: a.utm_medium ?? null,
    utm_campaign: a.utm_campaign ?? null,
    utm_content: a.utm_content ?? null,
    ref_code: a.ref_code ?? null,
    landing_path: a.landing_path ?? null,
    gclid: a.gclid ?? null,
    fbclid: a.fbclid ?? null,
  };
}
