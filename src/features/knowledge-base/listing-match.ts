import { factTokens } from "@/lib/facts/spans";
import type { PlaceDetails } from "@/lib/places/types";

// Know the business faster (board RKnowFaster, approved 10 Dec). Pure rules:
// - decision 5: ask "Is this you?" only when a listing has the same name (fuzzy) and city, or the
//   same phone; 2 or 3 such listings: the owner picks; anything weaker: ask nothing.
// - decision 6: no Google search when the account looks online-only (a creator category, or no
//   city and no phone to match on).
// - what a listing adds to Business info, and the card's lines.

export interface ListingWant {
  name: string | null;
  city: string | null;
  phone: string | null;
}

export type Judgement =
  | { kind: "one"; place: PlaceDetails }
  | { kind: "pick"; places: PlaceDetails[] }
  | { kind: "none" };

/** Most listings the owner picks from. */
export const PICK_MAX = 3;

const plain = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    // Letters of any script and digits stay; punctuation, symbols and emojis go.
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

// prettier-ignore
const FILLER = new Set([
  "the", "and", "official", "ph",
  // Company forms (owner, 11 Dec): "Zen Marine Charters LLC" is Zen Marine Charters.
  "co", "inc", "incorporated", "ltd", "limited", "llc", "corp", "corporation", "company", "pty",
  "gmbh",
]);

export const nameTokens = (s: string) =>
  plain(s)
    .split(" ")
    .filter((t) => t && !FILLER.has(t));

/** "charters" → "charter", "bakeries" → "bakery"; "glass", "bus" and short words stay. */
export function singular(word: string): string {
  if (word.length <= 3 || !/\p{L}$/u.test(word)) return word;
  if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith("s") && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

/**
 * The words two names are compared on (11 Dec): nameTokens with the last word singular, so
 * "Zen Marine Charters" and "Zen Marine Charter" are the same name.
 */
export const matchTokens = (s: string) => {
  const t = nameTokens(s);
  if (t.length) t[t.length - 1] = singular(t[t.length - 1]);
  return t;
};

/** Same business name, give or take spacing, "the", "&" and an extra word. */
export function nameMatches(want: string, got: string): boolean {
  const a = matchTokens(want);
  const b = matchTokens(got);
  if (!a.length || !b.length) return false;
  const ja = a.join("");
  const jb = b.join("");
  if (ja === jb) return true;
  // "Sunny Side" vs "Sunny Side Bakery": the shorter one, whole, inside the longer one.
  const [short, long] = ja.length <= jb.length ? [ja, jb] : [jb, ja];
  if (short.length >= 5 && long.includes(short)) return true;
  const sa = new Set(a);
  const shared = b.filter((t) => sa.has(t)).length;
  return shared / new Set([...a, ...b]).size >= 0.6;
}

// Short forms place names are written with ("St. Petersburg", "Ft Lauderdale", "Mt Pleasant").
const PLACE_WORDS: Record<string, string> = {
  st: "saint",
  ste: "sainte",
  ft: "fort",
  mt: "mount",
  pt: "port",
};

const placeWords = (s: string) =>
  plain(s)
    .split(" ")
    .filter(Boolean)
    .map((w) => PLACE_WORDS[w] ?? w)
    .join(" ");

/**
 * The city is in the listing's address, as whole words anywhere in it, any part of the address
 * (owner, 11 Dec): "Cebu" in "…, Lahug, Cebu City", "St. Petersburg" in "…, Saint Petersburg, FL".
 * "City" and "City of" are left out of the city. A neighbourhood Google doesn't write in the
 * address doesn't match: telling it's within ~30 km would need the city's coordinates (a paid
 * geocode call), so there is no distance check.
 */
export function cityMatches(city: string, address: string | null): boolean {
  if (!address) return false;
  const c = placeWords(city)
    .replace(/^city of /, "")
    .replace(/\bcity\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (c.length < 3) return false;
  return ` ${placeWords(address)} `.includes(` ${c} `);
}

const digits = (s: string) => s.replace(/\D/g, "");

/** Same phone: the last 9 digits agree (0917… and +63 917… alike), 7 digits at least. */
export function phoneMatches(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const da = digits(a);
  const db = digits(b);
  if (da.length < 7 || db.length < 7) return false;
  const n = Math.min(9, da.length, db.length);
  return da.slice(-n) === db.slice(-n);
}

/** Decision 5 for one listing. */
export function goodMatch(want: ListingWant, place: PlaceDetails): boolean {
  if (phoneMatches(want.phone, place.phone)) return true;
  return (
    !!want.name &&
    !!want.city &&
    nameMatches(want.name, place.name) &&
    cityMatches(want.city, place.address)
  );
}

/**
 * A listing Waggle may offer (11 Dec): not one Google marks permanently closed. A temporarily
 * closed one is still the business (its address and phone are right), so it stays.
 */
export const offerable = (place: PlaceDetails) => place.businessStatus !== "CLOSED_PERMANENTLY";

/** Decision 5 for the listings a search found (best first). */
export function judge(want: ListingWant, places: PlaceDetails[]): Judgement {
  const good = places.filter((p) => offerable(p) && goodMatch(want, p)).slice(0, PICK_MAX);
  if (good.length === 1) return { kind: "one", place: good[0] };
  if (good.length > 1) return { kind: "pick", places: good };
  return { kind: "none" };
}

/**
 * A strong name match, for a search with only a name (11 Dec): the same name give or take spacing,
 * "the" and "&", or every word of ours (2 at least) in Google's with at most one word more
 * ("Zen Marine Charters" and "Zen Marine Charters LLC"). Stricter than nameMatches.
 */
export function strongNameMatch(want: string, got: string): boolean {
  const a = matchTokens(want);
  const b = matchTokens(got);
  if (!a.length || !b.length) return false;
  if (a.join("") === b.join("")) return true;
  if (a.length < 2) return false;
  const sb = new Set(b);
  return a.every((t) => sb.has(t)) && b.length - a.length <= 1;
}

export type NameOnlyJudgement =
  { kind: "one"; place: PlaceDetails; plausible: 1 } | { kind: "none"; plausible: number };

/**
 * Name-only search (11 Dec, no city or phone to check with): "Is this you?" only when exactly one
 * listing is a strong name match and no other listing's name is close. Several plausible
 * listings ask nothing (no list to pick from without a city).
 */
export function judgeNameOnly(name: string, places: PlaceDetails[]): NameOnlyJudgement {
  const plausible = places
    .filter(offerable)
    .filter((p) => nameMatches(name, p.name) || strongNameMatch(name, p.name));
  const strong = plausible.filter((p) => strongNameMatch(name, p.name));
  if (strong.length === 1 && plausible.length === 1) {
    return { kind: "one", place: strong[0], plausible: 1 };
  }
  return { kind: "none", plausible: plausible.length };
}

// Creator-style categories on every platform (11 Dec): Facebook and Instagram's own, YouTube's
// and TikTok's creator types (Gaming, People & Blogs, vlogger, streamer) and LinkedIn's online-only
// industries (Online Audio and Video Media, Internet Publishing, Internet Marketplace Platforms).
const CREATOR =
  /\b(digital creator|creator|content creator|artist|blogger|personal blog|influencer|public figure|musician|band|writer|author|gamer|gaming|video creator|gaming video creator|podcast|podcaster|vlogg?er|vlog|youtuber|tiktoker|streamer|people (?:&|and) blogs|online audio and video media|internet publishing|internet marketplace platforms?|e-?commerce website|online store|website|education website)\b/i;

/** A creator-style category (online-only, whatever else the account says). */
export function looksCreator(category: string | null | undefined): boolean {
  return !!category && CREATOR.test(category);
}

/** Decision 6: no Google search. */
export function looksOnlineOnly(input: {
  category: string | null;
  city: string | null;
  phone: string | null;
}): boolean {
  if (input.category && CREATOR.test(input.category)) return true;
  return !input.city && !input.phone;
}

/**
 * What one connected account's profile says (every platform, 11 Dec): its own name, its free
 * text (bio, about, headline, description), and the structured phone, website and category when
 * the platform gives them. Any of it may be null. No platform gives Zernio a structured city
 * (docs, 11 Dec): the city is always read from the text.
 */
export interface ProfileClues {
  name: string | null;
  text: string | null;
  phone: string | null;
  website: string | null;
  category: string | null;
}

export interface CombinedClues {
  name: string | null;
  city: string | null;
  phone: string | null;
  /** The first website (callers keep only one Waggle may read). */
  websites: string[];
  /** One creator-style category only when every category the accounts give is one. */
  category: string | null;
}

/**
 * Several accounts connected before the search: combined, first account first (the one whose
 * connect started it). A structured phone beats one read from a bio; one platform's empty answer
 * never wipes another's. Pure.
 */
export function combineClues(sources: ProfileClues[]): CombinedClues {
  const first = <T>(pick: (s: ProfileClues) => T | null): T | null => {
    for (const s of sources) {
      const v = pick(s);
      if (v !== null && v !== undefined && v !== "") return v;
    }
    return null;
  };
  const categories = sources.flatMap((s) => (s.category?.trim() ? [s.category.trim()] : []));
  const real = categories.find((c) => !CREATOR.test(c));
  return {
    name: first((s) => s.name?.trim() || null),
    city: first((s) => cityFromText(s.text)),
    phone: first((s) => s.phone?.trim() || null) ?? first((s) => phoneFromText(s.text)),
    websites: sources.flatMap((s) => (s.website?.trim() ? [s.website.trim()] : [])),
    category: real ?? categories[0] ?? null,
  };
}

/** The search: "<name>, <city>", else "<name> <phone>". null: nothing to search with. */
export function listingQuery(want: ListingWant): string | null {
  const name = want.name?.trim();
  if (!name) return null;
  if (want.city?.trim()) return `${name}, ${want.city.trim()}`;
  if (want.phone?.trim()) return `${name} ${want.phone.trim()}`;
  return null;
}

/**
 * A town or city the bio states: after a 📍 pin, "Location:", "Address:", "based in" or
 * "located in", up to a separator. null when it doesn't say.
 */
export function cityFromText(text: string | null): string | null {
  if (!text) return null;
  const m =
    /📍\s*([^\n|•·/]{2,60})/u.exec(text) ??
    /\b(?:location|address|find us)\s*[:\-–]\s*([^\n|•·/]{2,60})/i.exec(text) ??
    /\b(?:based|located)\s+(?:in|at)\s+([^\n|•·/.!]{2,60})/i.exec(text);
  if (!m) return null;
  // "12 Gorordo Ave, Lahug, Cebu City" → the last part; "Cebu City, PH" → the first.
  const parts = m[1]
    .split(",")
    .map((p) => p.replace(/[^\p{L}\p{N} .'-]/gu, "").trim())
    .filter((p) => p.length >= 2 && !/^\d/.test(p));
  if (!parts.length) return null;
  const pick =
    parts.length > 1 && parts[parts.length - 1].length <= 3
      ? parts[parts.length - 2]
      : parts[parts.length - 1];
  return pick.slice(0, 60) || null;
}

/** The first phone number in a bio, as written. */
export function phoneFromText(text: string | null): string | null {
  if (!text) return null;
  const t = factTokens(text).find((x) => x.kind === "phone");
  return t ? t.text : null;
}

// ---- what a listing adds ----------------------------------------------------------------------

export type GoogleFactKey = "hours" | "address" | "phone" | "service";

export interface GoogleFact {
  key: GoogleFactKey;
  title: string;
  content: string;
}

const yesNo = (v: boolean | null, label: string) =>
  v === null ? null : `${label}: ${v ? "yes" : "no"}`;

/** The facts "Yes, that's me" adds to Business info, to check. */
export function googleFacts(place: PlaceDetails): GoogleFact[] {
  const out: GoogleFact[] = [];
  if (place.hours.length)
    out.push({ key: "hours", title: "Opening hours", content: place.hours.join("\n") });
  if (place.address) out.push({ key: "address", title: "Address", content: place.address });
  if (place.phone) out.push({ key: "phone", title: "Phone", content: place.phone });
  const service = [
    yesNo(place.takeout, "Takeout"),
    yesNo(place.delivery, "Delivery"),
    yesNo(place.dineIn, "Dine-in"),
  ].filter((l): l is string => !!l);
  if (service.length)
    out.push({ key: "service", title: "Takeout and delivery", content: service.join("\n") });
  return out;
}

const FACT_WORD: Record<GoogleFactKey, string> = {
  hours: "hours",
  address: "address",
  phone: "phone",
  service: "takeout",
};

/** "hours, phone, address and takeout": what the card says Waggle adds. */
export function factWords(keys: GoogleFactKey[]): string {
  const order: GoogleFactKey[] = ["hours", "phone", "address", "service"];
  const words = order.filter((k) => keys.includes(k)).map((k) => FACT_WORD[k]);
  if (words.length <= 1) return words[0] ?? "details";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** "Hours, phone, address, takeout": the knows-so-far row. */
export function factList(keys: GoogleFactKey[]): string {
  const order: GoogleFactKey[] = ["hours", "phone", "address", "service"];
  const words = order.filter((k) => keys.includes(k)).map((k) => FACT_WORD[k]);
  const s = words.join(", ");
  return s ? s[0].toUpperCase() + s.slice(1) : "";
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Open today 7 AM–8 PM", "Closed today", or null. `weekday`: 0 Sunday … 6 Saturday. */
export function todayLine(hours: string[], weekday: number): string | null {
  const day = DAY_NAMES[weekday];
  const line = hours.find((h) => h.toLowerCase().startsWith(day.toLowerCase()));
  if (!line) return null;
  const rest = line.slice(line.indexOf(":") + 1).trim();
  if (!rest) return null;
  if (/^closed$/i.test(rest)) return "Closed today";
  if (/open 24 hours/i.test(rest)) return "Open 24 hours today";
  const tidy = rest
    .replace(/:00(?=\s?[AP]M)/g, "")
    .replace(/\s*[–-]\s*/g, "–")
    .replace(/ | /g, " ");
  return `Open today ${tidy}`;
}

/** "Bakery · ★ 4.7 (212 reviews)": the card's second line. */
export function kindLine(place: PlaceDetails): string {
  const type = place.types.find(
    (t) => !["point_of_interest", "establishment", "store", "food"].includes(t),
  );
  const kind = type ? type.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : null;
  const stars =
    place.rating !== null
      ? `★ ${place.rating.toFixed(1)}${place.ratingCount !== null ? ` (${place.ratingCount} ${place.ratingCount === 1 ? "review" : "reviews"})` : ""}`
      : null;
  return [kind, stars].filter(Boolean).join(" · ");
}
