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

/**
 * The picker: +1 first (the ads run in the US), then the countries owners sign up from, then every
 * other country A to Z (TestFi, 16 Dec: testers outside the first list couldn't sign up). Small
 * territories that share another country's calling code are left out (Guernsey, Jersey, Åland…);
 * their numbers still work typed with their own "+".
 */
export const COMMON_COUNTRY_COUNT = 20;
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
  { code: "AF", name: "Afghanistan", dial: "93" },
  { code: "AL", name: "Albania", dial: "355" },
  { code: "DZ", name: "Algeria", dial: "213" },
  { code: "AS", name: "American Samoa", dial: "1" },
  { code: "AD", name: "Andorra", dial: "376" },
  { code: "AO", name: "Angola", dial: "244" },
  { code: "AI", name: "Anguilla", dial: "1" },
  { code: "AG", name: "Antigua and Barbuda", dial: "1" },
  { code: "AR", name: "Argentina", dial: "54" },
  { code: "AM", name: "Armenia", dial: "374" },
  { code: "AW", name: "Aruba", dial: "297" },
  { code: "AT", name: "Austria", dial: "43" },
  { code: "AZ", name: "Azerbaijan", dial: "994" },
  { code: "BS", name: "Bahamas", dial: "1" },
  { code: "BH", name: "Bahrain", dial: "973" },
  { code: "BD", name: "Bangladesh", dial: "880" },
  { code: "BB", name: "Barbados", dial: "1" },
  { code: "BY", name: "Belarus", dial: "375" },
  { code: "BE", name: "Belgium", dial: "32" },
  { code: "BZ", name: "Belize", dial: "501" },
  { code: "BJ", name: "Benin", dial: "229" },
  { code: "BM", name: "Bermuda", dial: "1" },
  { code: "BT", name: "Bhutan", dial: "975" },
  { code: "BO", name: "Bolivia", dial: "591" },
  { code: "BA", name: "Bosnia and Herzegovina", dial: "387" },
  { code: "BW", name: "Botswana", dial: "267" },
  { code: "BN", name: "Brunei", dial: "673" },
  { code: "BG", name: "Bulgaria", dial: "359" },
  { code: "BF", name: "Burkina Faso", dial: "226" },
  { code: "BI", name: "Burundi", dial: "257" },
  { code: "KH", name: "Cambodia", dial: "855" },
  { code: "CM", name: "Cameroon", dial: "237" },
  { code: "CV", name: "Cape Verde", dial: "238" },
  { code: "KY", name: "Cayman Islands", dial: "1" },
  { code: "CF", name: "Central African Republic", dial: "236" },
  { code: "TD", name: "Chad", dial: "235" },
  { code: "CL", name: "Chile", dial: "56" },
  { code: "CN", name: "China", dial: "86" },
  { code: "CO", name: "Colombia", dial: "57" },
  { code: "KM", name: "Comoros", dial: "269" },
  { code: "CG", name: "Congo", dial: "242" },
  { code: "CD", name: "Congo (DRC)", dial: "243" },
  { code: "CK", name: "Cook Islands", dial: "682" },
  { code: "CR", name: "Costa Rica", dial: "506" },
  { code: "CI", name: "Côte d’Ivoire", dial: "225" },
  { code: "HR", name: "Croatia", dial: "385" },
  { code: "CU", name: "Cuba", dial: "53" },
  { code: "CW", name: "Curaçao", dial: "599" },
  { code: "CY", name: "Cyprus", dial: "357" },
  { code: "CZ", name: "Czechia", dial: "420" },
  { code: "DK", name: "Denmark", dial: "45" },
  { code: "DJ", name: "Djibouti", dial: "253" },
  { code: "DM", name: "Dominica", dial: "1" },
  { code: "DO", name: "Dominican Republic", dial: "1" },
  { code: "EC", name: "Ecuador", dial: "593" },
  { code: "EG", name: "Egypt", dial: "20" },
  { code: "SV", name: "El Salvador", dial: "503" },
  { code: "GQ", name: "Equatorial Guinea", dial: "240" },
  { code: "ER", name: "Eritrea", dial: "291" },
  { code: "EE", name: "Estonia", dial: "372" },
  { code: "SZ", name: "Eswatini", dial: "268" },
  { code: "ET", name: "Ethiopia", dial: "251" },
  { code: "FK", name: "Falkland Islands", dial: "500" },
  { code: "FO", name: "Faroe Islands", dial: "298" },
  { code: "FJ", name: "Fiji", dial: "679" },
  { code: "FI", name: "Finland", dial: "358" },
  { code: "GF", name: "French Guiana", dial: "594" },
  { code: "PF", name: "French Polynesia", dial: "689" },
  { code: "GA", name: "Gabon", dial: "241" },
  { code: "GM", name: "Gambia", dial: "220" },
  { code: "GE", name: "Georgia", dial: "995" },
  { code: "GH", name: "Ghana", dial: "233" },
  { code: "GI", name: "Gibraltar", dial: "350" },
  { code: "GR", name: "Greece", dial: "30" },
  { code: "GL", name: "Greenland", dial: "299" },
  { code: "GD", name: "Grenada", dial: "1" },
  { code: "GP", name: "Guadeloupe", dial: "590" },
  { code: "GU", name: "Guam", dial: "1" },
  { code: "GT", name: "Guatemala", dial: "502" },
  { code: "GN", name: "Guinea", dial: "224" },
  { code: "GW", name: "Guinea-Bissau", dial: "245" },
  { code: "GY", name: "Guyana", dial: "592" },
  { code: "HT", name: "Haiti", dial: "509" },
  { code: "HN", name: "Honduras", dial: "504" },
  { code: "HK", name: "Hong Kong", dial: "852" },
  { code: "HU", name: "Hungary", dial: "36" },
  { code: "IS", name: "Iceland", dial: "354" },
  { code: "ID", name: "Indonesia", dial: "62" },
  { code: "IR", name: "Iran", dial: "98" },
  { code: "IQ", name: "Iraq", dial: "964" },
  { code: "IL", name: "Israel", dial: "972" },
  { code: "JM", name: "Jamaica", dial: "1" },
  { code: "JP", name: "Japan", dial: "81" },
  { code: "JO", name: "Jordan", dial: "962" },
  { code: "KZ", name: "Kazakhstan", dial: "7" },
  { code: "KE", name: "Kenya", dial: "254" },
  { code: "KI", name: "Kiribati", dial: "686" },
  { code: "XK", name: "Kosovo", dial: "383" },
  { code: "KW", name: "Kuwait", dial: "965" },
  { code: "KG", name: "Kyrgyzstan", dial: "996" },
  { code: "LA", name: "Laos", dial: "856" },
  { code: "LV", name: "Latvia", dial: "371" },
  { code: "LB", name: "Lebanon", dial: "961" },
  { code: "LS", name: "Lesotho", dial: "266" },
  { code: "LR", name: "Liberia", dial: "231" },
  { code: "LY", name: "Libya", dial: "218" },
  { code: "LI", name: "Liechtenstein", dial: "423" },
  { code: "LT", name: "Lithuania", dial: "370" },
  { code: "LU", name: "Luxembourg", dial: "352" },
  { code: "MO", name: "Macao", dial: "853" },
  { code: "MG", name: "Madagascar", dial: "261" },
  { code: "MW", name: "Malawi", dial: "265" },
  { code: "MV", name: "Maldives", dial: "960" },
  { code: "ML", name: "Mali", dial: "223" },
  { code: "MT", name: "Malta", dial: "356" },
  { code: "MH", name: "Marshall Islands", dial: "692" },
  { code: "MQ", name: "Martinique", dial: "596" },
  { code: "MR", name: "Mauritania", dial: "222" },
  { code: "MU", name: "Mauritius", dial: "230" },
  { code: "FM", name: "Micronesia", dial: "691" },
  { code: "MD", name: "Moldova", dial: "373" },
  { code: "MC", name: "Monaco", dial: "377" },
  { code: "MN", name: "Mongolia", dial: "976" },
  { code: "ME", name: "Montenegro", dial: "382" },
  { code: "MS", name: "Montserrat", dial: "1" },
  { code: "MA", name: "Morocco", dial: "212" },
  { code: "MZ", name: "Mozambique", dial: "258" },
  { code: "MM", name: "Myanmar", dial: "95" },
  { code: "NA", name: "Namibia", dial: "264" },
  { code: "NR", name: "Nauru", dial: "674" },
  { code: "NP", name: "Nepal", dial: "977" },
  { code: "NC", name: "New Caledonia", dial: "687" },
  { code: "NI", name: "Nicaragua", dial: "505" },
  { code: "NE", name: "Niger", dial: "227" },
  { code: "NG", name: "Nigeria", dial: "234" },
  { code: "KP", name: "North Korea", dial: "850" },
  { code: "MK", name: "North Macedonia", dial: "389" },
  { code: "MP", name: "Northern Mariana Islands", dial: "1" },
  { code: "NO", name: "Norway", dial: "47" },
  { code: "OM", name: "Oman", dial: "968" },
  { code: "PK", name: "Pakistan", dial: "92" },
  { code: "PW", name: "Palau", dial: "680" },
  { code: "PS", name: "Palestine", dial: "970" },
  { code: "PA", name: "Panama", dial: "507" },
  { code: "PG", name: "Papua New Guinea", dial: "675" },
  { code: "PY", name: "Paraguay", dial: "595" },
  { code: "PE", name: "Peru", dial: "51" },
  { code: "PL", name: "Poland", dial: "48" },
  { code: "PT", name: "Portugal", dial: "351" },
  { code: "QA", name: "Qatar", dial: "974" },
  { code: "RE", name: "Réunion", dial: "262" },
  { code: "RO", name: "Romania", dial: "40" },
  { code: "RU", name: "Russia", dial: "7" },
  { code: "RW", name: "Rwanda", dial: "250" },
  { code: "KN", name: "Saint Kitts and Nevis", dial: "1" },
  { code: "LC", name: "Saint Lucia", dial: "1" },
  { code: "VC", name: "Saint Vincent and the Grenadines", dial: "1" },
  { code: "WS", name: "Samoa", dial: "685" },
  { code: "SM", name: "San Marino", dial: "378" },
  { code: "ST", name: "São Tomé and Príncipe", dial: "239" },
  { code: "SA", name: "Saudi Arabia", dial: "966" },
  { code: "SN", name: "Senegal", dial: "221" },
  { code: "RS", name: "Serbia", dial: "381" },
  { code: "SC", name: "Seychelles", dial: "248" },
  { code: "SL", name: "Sierra Leone", dial: "232" },
  { code: "SX", name: "Sint Maarten", dial: "1" },
  { code: "SK", name: "Slovakia", dial: "421" },
  { code: "SI", name: "Slovenia", dial: "386" },
  { code: "SB", name: "Solomon Islands", dial: "677" },
  { code: "SO", name: "Somalia", dial: "252" },
  { code: "KR", name: "South Korea", dial: "82" },
  { code: "SS", name: "South Sudan", dial: "211" },
  { code: "LK", name: "Sri Lanka", dial: "94" },
  { code: "SD", name: "Sudan", dial: "249" },
  { code: "SR", name: "Suriname", dial: "597" },
  { code: "SE", name: "Sweden", dial: "46" },
  { code: "CH", name: "Switzerland", dial: "41" },
  { code: "SY", name: "Syria", dial: "963" },
  { code: "TW", name: "Taiwan", dial: "886" },
  { code: "TJ", name: "Tajikistan", dial: "992" },
  { code: "TZ", name: "Tanzania", dial: "255" },
  { code: "TH", name: "Thailand", dial: "66" },
  { code: "TL", name: "Timor-Leste", dial: "670" },
  { code: "TG", name: "Togo", dial: "228" },
  { code: "TO", name: "Tonga", dial: "676" },
  { code: "TT", name: "Trinidad and Tobago", dial: "1" },
  { code: "TN", name: "Tunisia", dial: "216" },
  { code: "TR", name: "Türkiye", dial: "90" },
  { code: "TM", name: "Turkmenistan", dial: "993" },
  { code: "TC", name: "Turks and Caicos Islands", dial: "1" },
  { code: "TV", name: "Tuvalu", dial: "688" },
  { code: "UG", name: "Uganda", dial: "256" },
  { code: "UA", name: "Ukraine", dial: "380" },
  { code: "UY", name: "Uruguay", dial: "598" },
  { code: "UZ", name: "Uzbekistan", dial: "998" },
  { code: "VU", name: "Vanuatu", dial: "678" },
  { code: "VA", name: "Vatican City", dial: "39" },
  { code: "VE", name: "Venezuela", dial: "58" },
  { code: "VN", name: "Vietnam", dial: "84" },
  { code: "VG", name: "British Virgin Islands", dial: "1" },
  { code: "VI", name: "U.S. Virgin Islands", dial: "1" },
  { code: "YE", name: "Yemen", dial: "967" },
  { code: "ZM", name: "Zambia", dial: "260" },
  { code: "ZW", name: "Zimbabwe", dial: "263" },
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
