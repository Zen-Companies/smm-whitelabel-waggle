import { cityFromText, nameTokens } from "./listing-match";

// Know the business faster for accounts with no bio (owner, 11 Dec): an Instagram connected with
// Instagram Login (Zernio can't look the profile up), TikTok or YouTube gives Waggle a name and
// nothing to search with. The 30-day read's post captions often say where the business is and
// what it's called. Plain parsing, no AI, conservative: a wrong city or name would ask "Is this
// you?" about someone else. Pure; caption text never leaves these functions (no logs).

// ---- the city ----------------------------------------------------------------------------------

// prettier-ignore
const US_STATES: Record<string, string> = {
  AL: "alabama", AK: "alaska", AZ: "arizona", AR: "arkansas", CA: "california", CO: "colorado",
  CT: "connecticut", DE: "delaware", FL: "florida", GA: "georgia", HI: "hawaii", ID: "idaho",
  IL: "illinois", IN: "indiana", IA: "iowa", KS: "kansas", KY: "kentucky", LA: "louisiana",
  ME: "maine", MD: "maryland", MA: "massachusetts", MI: "michigan", MN: "minnesota",
  MS: "mississippi", MO: "missouri", MT: "montana", NE: "nebraska", NV: "nevada",
  NH: "new hampshire", NJ: "new jersey", NM: "new mexico", NY: "new york", NC: "north carolina",
  ND: "north dakota", OH: "ohio", OK: "oklahoma", OR: "oregon", PA: "pennsylvania",
  RI: "rhode island", SC: "south carolina", SD: "south dakota", TN: "tennessee", TX: "texas",
  UT: "utah", VT: "vermont", VA: "virginia", WA: "washington", WV: "west virginia",
  WI: "wisconsin", WY: "wyoming", DC: "district of columbia", PR: "puerto rico",
};
const STATE_NAMES = new Set(Object.values(US_STATES));

/** "Florida 32550", "FL", "fl 32550-1234": a US state (name or code), maybe with a ZIP. */
function stateAndZip(part: string): { zip: boolean } | null {
  const m = /^([A-Za-z][A-Za-z .]{1,24}?)\.?(?:\s+(\d{5}(?:-\d{4})?))?[^\p{L}\p{N}]*$/u.exec(
    part.trim(),
  );
  if (!m) return null;
  const word = m[1].trim();
  const isCode = /^[A-Z]{2}$/.test(word) && word in US_STATES;
  if (!isCode && !STATE_NAMES.has(word.toLowerCase())) return null;
  return { zip: !!m[2] };
}

const CAP_WORD = /^[A-Z][\p{L}'’.-]*$/u;
/** Street words end the city's run ("123 Ocean Dr Miami" → "Miami"). */
const STREET =
  /^(?:dr|st|ave|av|rd|blvd|street|avenue|road|drive|hwy|highway|ln|lane|way|ct|court|pl|place|pkwy|parkway|suite|ste|unit|bldg|floor|fl)\.?$/i;

/** The trailing run of 1–3 Capitalised words ("123 Ocean Dr Miami" → "Miami"). */
function trailingName(part: string): { name: string; whole: boolean } | null {
  const words = part
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const run: string[] = [];
  for (let i = words.length - 1; i >= 0 && run.length < 3; i -= 1) {
    if (!CAP_WORD.test(words[i]) || STREET.test(words[i])) break;
    run.unshift(words[i]);
  }
  if (!run.length) return null;
  const name = run.join(" ").replace(/[.]+$/, "");
  if (STATE_NAMES.has(name.toLowerCase())) return null;
  return { name, whole: run.length === words.length };
}

/**
 * A US address line's city: "…, Miami, Florida 32550" or "Miami, FL" → Miami. With a ZIP the
 * last Capitalised words before the state; without one the part before the state must be the
 * city alone ("Miami, FL" on its own line), so "We love Miami, Florida…" reads nothing.
 */
export function cityFromAddressLine(text: string | null): string | null {
  if (!text) return null;
  for (const line of text.split(/\n/)) {
    const parts = line.split(",");
    for (let i = 1; i < parts.length; i += 1) {
      const state = stateAndZip(parts[i]);
      if (!state) continue;
      const before = trailingName(parts[i - 1]);
      if (!before) continue;
      if (state.zip || before.whole) return before.name;
    }
  }
  return null;
}

interface KnownCity {
  name: string;
  country: string;
}

// prettier-ignore
const CITIES: [string, string][] = [
  // US
  ["Miami", "US"], ["Orlando", "US"], ["Tampa", "US"], ["Jacksonville", "US"],
  ["Fort Lauderdale", "US"], ["Destin", "US"], ["Key West", "US"], ["Naples", "US"],
  ["Sarasota", "US"], ["Pensacola", "US"], ["Atlanta", "US"], ["Savannah", "US"],
  ["Charleston", "US"], ["Nashville", "US"], ["Memphis", "US"], ["New Orleans", "US"],
  ["Houston", "US"], ["Dallas", "US"], ["Austin", "US"], ["San Antonio", "US"], ["El Paso", "US"],
  ["Phoenix", "US"], ["Scottsdale", "US"], ["Tucson", "US"], ["Las Vegas", "US"],
  ["Los Angeles", "US"], ["San Diego", "US"], ["San Francisco", "US"], ["San Jose", "US"],
  ["Sacramento", "US"], ["Oakland", "US"], ["Portland", "US"], ["Seattle", "US"], ["Denver", "US"],
  ["Boulder", "US"], ["Salt Lake City", "US"], ["Chicago", "US"], ["Detroit", "US"],
  ["Minneapolis", "US"], ["Milwaukee", "US"], ["St Louis", "US"], ["Kansas City", "US"],
  ["Indianapolis", "US"], ["Columbus", "US"], ["Cleveland", "US"], ["Cincinnati", "US"],
  ["Pittsburgh", "US"], ["Philadelphia", "US"], ["New York", "US"], ["Brooklyn", "US"],
  ["Boston", "US"], ["Baltimore", "US"], ["Washington DC", "US"], ["Richmond", "US"],
  ["Charlotte", "US"], ["Raleigh", "US"], ["Honolulu", "US"], ["Anchorage", "US"],
  ["Albuquerque", "US"], ["Oklahoma City", "US"], ["Louisville", "US"], ["Birmingham", "US"],
  ["San Juan", "PR"],
  // Canada
  ["Toronto", "CA"], ["Vancouver", "CA"], ["Montreal", "CA"], ["Calgary", "CA"], ["Edmonton", "CA"],
  ["Ottawa", "CA"], ["Winnipeg", "CA"], ["Halifax", "CA"],
  // Philippines
  ["Manila", "PH"], ["Makati", "PH"], ["Quezon City", "PH"], ["Taguig", "PH"], ["Pasig", "PH"],
  ["Cebu", "PH"], ["Cebu City", "PH"], ["Davao", "PH"], ["Iloilo", "PH"], ["Baguio", "PH"],
  ["Dumaguete", "PH"], ["Bacolod", "PH"], ["Cagayan de Oro", "PH"],
  // Elsewhere
  ["London", "GB"], ["Manchester", "GB"], ["Liverpool", "GB"], ["Edinburgh", "GB"],
  ["Glasgow", "GB"], ["Dublin", "IE"], ["Sydney", "AU"], ["Melbourne", "AU"], ["Brisbane", "AU"],
  ["Perth", "AU"], ["Adelaide", "AU"], ["Auckland", "NZ"], ["Wellington", "NZ"],
  ["Singapore", "SG"], ["Kuala Lumpur", "MY"], ["Dubai", "AE"], ["Mumbai", "IN"], ["Delhi", "IN"],
  ["Bangalore", "IN"], ["Cape Town", "ZA"], ["Johannesburg", "ZA"], ["Mexico City", "MX"],
  ["Cancun", "MX"], ["Berlin", "DE"], ["Paris", "FR"], ["Madrid", "ES"], ["Barcelona", "ES"],
  ["Rome", "IT"], ["Amsterdam", "NL"],
];
const CITY_TAGS = new Map<string, KnownCity>(
  CITIES.map(([name, country]) => [name.toLowerCase().replace(/[^a-z]/g, ""), { name, country }]),
);
CITY_TAGS.set("nyc", { name: "New York", country: "US" });
/** A city hashtag may carry one of these after the city (#miamibeach); nothing else (#miamivice). */
const TAG_SUFFIXES = ["", "beach", "city", "area", "local", "eats", "life"];

/** The known city a hashtag names (#miami, #miamibeach → Miami), or null. */
export function cityFromHashtag(tag: string): KnownCity | null {
  const t = tag.toLowerCase().replace(/^#/, "");
  for (const suffix of TAG_SUFFIXES) {
    if (suffix && !t.endsWith(suffix)) continue;
    const city = CITY_TAGS.get(suffix ? t.slice(0, -suffix.length) : t);
    if (city) return city;
  }
  return null;
}

const plainCity = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}]+/gu, " ")
    .trim();

/** Captions that must agree on a city before Waggle searches with it (owner, 11 Dec). */
export const CAPTION_CITY_MIN = 2;

/**
 * Pure: the city the account's captions point to, newest caption first. Only used when the
 * profiles and bios give no city (theirs always wins). A caption counts once for a city, whether
 * it states it (📍, "Location:", "based in", or a US address line) or tags it (a known city, in
 * the owner's country when it's known). A city needs CAPTION_CITY_MIN captions (one trip post
 * isn't home, 11 Dec). Captions that state a city are counted first; then stated and tagged
 * together. A tie between two cities gives nothing.
 */
export function cityFromCaptions(
  captions: readonly string[],
  opts: { country?: string | null } = {},
): { city: string; from: "caption_text" | "hashtag" } | null {
  type Votes = Map<string, { city: string; votes: number; stated: boolean }>;
  const stated: Votes = new Map();
  const any: Votes = new Map();
  const vote = (into: Votes, city: string, isStated: boolean) => {
    const key = plainCity(city);
    const cur = into.get(key);
    into.set(key, {
      city: cur?.city ?? city,
      votes: (cur?.votes ?? 0) + 1,
      stated: (cur?.stated ?? false) || isStated,
    });
  };
  const country = opts.country?.toUpperCase() ?? null;
  for (const caption of captions) {
    if (!caption) continue;
    // This caption's cities, each once: key → [name, stated].
    const here = new Map<string, [string, boolean]>();
    // The address line first: "📍 Miami, Florida 32550" is Miami, not "Florida 32550".
    const said = cityFromAddressLine(caption) ?? cityFromText(caption);
    if (said && !STATE_NAMES.has(said.toLowerCase()) && !/\d/.test(said) && plainCity(said)) {
      here.set(plainCity(said), [said, true]);
    }
    for (const m of caption.matchAll(/#([\p{L}]{3,40})/gu)) {
      const city = cityFromHashtag(m[1]);
      if (!city || (country && city.country !== country)) continue;
      const key = plainCity(city.name);
      if (key && !here.has(key)) here.set(key, [city.name, false]);
    }
    for (const [name, isStated] of here.values()) {
      if (isStated) vote(stated, name, true);
      vote(any, name, isStated);
    }
  }
  const best = (from: Votes) => {
    const all = [...from.values()].sort((a, b) => b.votes - a.votes);
    if (!all.length || all[0].votes < CAPTION_CITY_MIN) return null;
    if (all.length > 1 && all[1].votes === all[0].votes) return null;
    return all[0];
  };
  const s = best(stated);
  if (s) return { city: s.city, from: "caption_text" };
  const a = best(any);
  return a ? { city: a.city, from: a.stated ? "caption_text" : "hashtag" } : null;
}

// ---- the name ----------------------------------------------------------------------------------

// prettier-ignore
const GENERIC = new Set([
  "test", "testing", "page", "demo", "sample", "my", "business", "account", "profile", "new",
  "untitled", "instagram", "facebook", "tiktok", "youtube", "channel", "user", "official", "shop",
  "store", "page1", "test1", "temp", "example", "your", "name", "here",
]);

/**
 * Pure: a display name that says nothing about the business: empty, the handle itself, a
 * "test"/"demo" name, or only words like "Page", "My Business", "Official".
 */
export function looksGenericName(name: string | null | undefined, handle?: string | null): boolean {
  const tokens = nameTokens(name ?? "");
  if (!tokens.length) return true;
  const joined = tokens.join("");
  const h = (handle ?? "")
    .toLowerCase()
    .replace(/^@/, "")
    .replace(/[^a-z0-9]+/g, "");
  if (h && joined === h) return true;
  if (tokens.some((t) => t === "test" || t === "testing" || t === "demo")) return true;
  return tokens.every((t) => GENERIC.has(t) || /^\d+$/.test(t));
}

/** Words a business name ends with ("Zen Marine Charters", "Sunny Side Bakery"). */
const BUSINESS_NOUNS =
  "Charters?|Bakery|Bakeshop|Bakeshoppe|Caf[eé]|Coffee|Roasters|Kitchen|Grill|Bistro|Restaurant|Eatery|Diner|Pizzeria|Taqueria|Bar|Brewery|Brewing|Salon|Spa|Barbershop|Barbers|Studio|Studios|Boutique|Florist|Florals|Flowers|Fitness|Gym|Yoga|Pilates|Clinic|Dental|Dentistry|Wellness|Massage|Nails|Lashes|Tattoo|Tours|Travel|Rentals|Cruises|Boats|Marine|Fishing|Surf|Dive|Diving|Auto|Motors|Repairs?|Plumbing|Electric|Roofing|Landscaping|Cleaning|Services|Realty|Properties|Photography|Catering|Events|Market|Mart|Pharmacy|Hotel|Inn|Resort|Lodge|Academy|School|Tutoring|Daycare|Pets|Grooming|Veterinary|Co\\.?|Company|LLC|Inc\\.?";
const NAME_RUN = new RegExp(
  String.raw`((?:[A-Z][\p{L}'’&.-]*|&|of|the|and|de|la)(?:\s+(?:[A-Z][\p{L}'’&.-]*|&|of|the|and|de|la)){0,4}\s+(?:${BUSINESS_NOUNS}))(?![\p{L}])`,
  "gu",
);
/** Sentence starts that aren't part of a name ("Book Zen Marine Charters" → "Zen Marine Charters"). */
// prettier-ignore
const LEAD = new Set([
  "book", "visit", "welcome", "join", "call", "come", "follow", "try", "at", "with", "from", "to",
  "our", "your", "my", "this", "thanks", "thank", "love", "happy", "meet", "order", "dm",
  "contact", "check", "explore", "discover", "enjoy", "celebrate", "today", "tonight", "the",
  "and", "of", "a", "an", "only", "now", "open", "here", "about", "by", "for", "in", "on",
]);

function tidyName(run: string): string | null {
  const words = run.split(/\s+/);
  while (words.length && LEAD.has(words[0].toLowerCase().replace(/[^a-z]/g, ""))) words.shift();
  // A name is the business word with at least one word before it.
  if (words.length < 2) return null;
  const name = words.join(" ").replace(/[.,!]+$/, "");
  return name.length <= 60 ? name : null;
}

/**
 * Pure: the business name the texts state most (captions, bio), as a run of Capitalised words
 * ending in a business word ("Zen Marine Charters"). Ties go to the first seen. null: none.
 */
export function nameFromTexts(texts: readonly (string | null | undefined)[]): string | null {
  const votes = new Map<string, { name: string; votes: number; first: number }>();
  let order = 0;
  for (const text of texts) {
    if (!text) continue;
    const seen = new Set<string>();
    for (const m of text.matchAll(NAME_RUN)) {
      const name = tidyName(m[1]);
      if (!name) continue;
      const key = nameTokens(name).join(" ");
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const cur = votes.get(key);
      votes.set(key, {
        name: cur?.name ?? name,
        votes: (cur?.votes ?? 0) + 1,
        first: cur?.first ?? order++,
      });
    }
  }
  const all = [...votes.values()].sort((a, b) => b.votes - a.votes || a.first - b.first);
  return all[0]?.name ?? null;
}
