// Mobile number at sign-up (board "Mobile number and SMS consent", approved 2 Dec). Pure: the
// country list for the picker, checking a typed number and storing it in international (E.164)
// form, and the SMS consent wording with its version (kept as proof of what was agreed to).

export interface Country {
  /** ISO 3166-1 alpha-2. */
  code: string;
  name: string;
  /** Calling code without "+". */
  dial: string;
}

/** The picker: +1 first (the ads run in the US), then the countries owners sign up from. */
export const COUNTRIES: readonly Country[] = [
  { code: "US", name: "United States", dial: "1" },
  { code: "CA", name: "Canada", dial: "1" },
  { code: "PH", name: "Philippines", dial: "63" },
  { code: "GB", name: "United Kingdom", dial: "44" },
  { code: "AU", name: "Australia", dial: "61" },
  { code: "NZ", name: "New Zealand", dial: "64" },
  { code: "IE", name: "Ireland", dial: "353" },
  { code: "MX", name: "Mexico", dial: "52" },
  { code: "PR", name: "Puerto Rico", dial: "1" },
  { code: "IN", name: "India", dial: "91" },
  { code: "SG", name: "Singapore", dial: "65" },
  { code: "MY", name: "Malaysia", dial: "60" },
  { code: "AE", name: "United Arab Emirates", dial: "971" },
  { code: "ZA", name: "South Africa", dial: "27" },
  { code: "DE", name: "Germany", dial: "49" },
  { code: "FR", name: "France", dial: "33" },
  { code: "ES", name: "Spain", dial: "34" },
  { code: "IT", name: "Italy", dial: "39" },
  { code: "NL", name: "Netherlands", dial: "31" },
  { code: "BR", name: "Brazil", dial: "55" },
];
export const DEFAULT_COUNTRY = "US";

export const countryOf = (code: string | null | undefined): Country =>
  COUNTRIES.find((c) => c.code === code) ?? COUNTRIES[0]!;

/** The flag emoji for a country code ("US" → 🇺🇸). */
export function flagOf(code: string): string {
  return [...code.toUpperCase()]
    .map((ch) => String.fromCodePoint(0x1f1e6 + ch.charCodeAt(0) - 65))
    .join("");
}

export type PhoneResult = { ok: true; e164: string } | { ok: false; error: string };

export const PHONE_ERRORS = {
  missing: "Add your mobile number to continue.",
  short: "That number looks too short. Check it and try again.",
  long: "That number looks too long. Check it and try again.",
  invalid: "That doesn’t look like a mobile number. Check it and try again.",
} as const;

/**
 * Pure: a typed number in the picked country, as +<country><number>. A number typed with its own
 * "+" wins over the picker. +1 numbers are 10 digits (area code not starting 0 or 1); others
 * 6 to 14 digits after the country code (E.164 allows 15 in all).
 */
export function normalizePhone(countryCode: string, raw: string): PhoneResult {
  const typed = raw.trim();
  if (!typed) return { ok: false, error: PHONE_ERRORS.missing };
  if (/[^\d\s().+-]/.test(typed)) return { ok: false, error: PHONE_ERRORS.invalid };
  const digits = typed.replace(/\D/g, "");
  if (!digits) return { ok: false, error: PHONE_ERRORS.missing };

  let full: string;
  if (typed.startsWith("+") || typed.startsWith("00")) {
    full = typed.startsWith("00") ? digits.slice(2) : digits;
  } else {
    const country = countryOf(countryCode);
    let national = digits;
    // A leading trunk 0 is dropped (UK 07…, PH 09…); +1 numbers sometimes come with their 1.
    if (country.dial === "1" && national.length === 11 && national.startsWith("1")) {
      national = national.slice(1);
    } else if (country.dial !== "1" && national.startsWith("0")) {
      national = national.replace(/^0+/, "");
    }
    full = `${country.dial}${national}`;
  }

  if (full.startsWith("1")) {
    const national = full.slice(1);
    if (national.length < 10) return { ok: false, error: PHONE_ERRORS.short };
    if (national.length > 10) return { ok: false, error: PHONE_ERRORS.long };
    if (/^[01]/.test(national)) return { ok: false, error: PHONE_ERRORS.invalid };
    return { ok: true, e164: `+${full}` };
  }
  if (full.length < 8) return { ok: false, error: PHONE_ERRORS.short };
  if (full.length > 15) return { ok: false, error: PHONE_ERRORS.long };
  if (full.startsWith("0")) return { ok: false, error: PHONE_ERRORS.invalid };
  return { ok: true, e164: `+${full}` };
}

/** Pure: a stored number for showing ("+15552018890" → "+1 (555) 201-8890"; others spaced). */
export function formatPhone(e164: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  if (m) return `+1 (${m[1]}) ${m[2]}-${m[3]}`;
  return e164;
}

/** Where someone agreed (or didn't): kept with the choice. */
export const SMS_CONSENT_SOURCES = ["signup", "after_google", "settings"] as const;
export type SmsConsentSource = (typeof SMS_CONSENT_SOURCES)[number];

/** What the number is for (the agreed Dec 1 flow): under the field at sign-up, and on /phone. */
export const PHONE_WHY = "We text you when a hot lead comes in or a platform disconnects.";
/**
 * Step 2, Protect your account (Walter's Phone screen, 5 Dec; framed as account security,
 * owner, 11 Dec: "Where should we text you?" read as too much of an ask right after sign-up). His "Nothing else." is left
 * out: the consent box also covers tips and offers.
 */
export const PHONE_STEP_WHY =
  "You're about to connect your social accounts. Add your mobile so we can reach you right away if one disconnects or needs you.";
export const PHONE_WHY_LONG =
  "When a hot lead comes in or a platform disconnects, we text you right away.";

/** The checkbox's wording, versioned: change the version whenever the words change. */
export const SMS_CONSENT_VERSION = "2026-12-02";
export const SMS_CONSENT_TEXT =
  "Yes, text me about my account, tips and offers from Waggle. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help.";
