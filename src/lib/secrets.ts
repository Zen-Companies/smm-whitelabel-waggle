// Text that looks like a password, a card number or an API key: stopped before any AI call and
// never saved (setup's typing box, 23 Nov; the automations chat, 10 Dec). Pure.

function luhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

const SECRET_WORDS =
  /\b(pass(?:word|code|wd)|pwd|pin(?: code)?|otp|cvv|cvc|security code|api[ _-]?key|secret key|access token|login code)\b\s*(?:is|:|=|-)?\s*\S{3,}/i;
const KEY_SHAPES = [
  /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{8,}/,
  /\bsk-[A-Za-z0-9_-]{16,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bxox[abpr]-[A-Za-z0-9-]{10,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
];

/** Pure: the text looks like a password, a card number or an API key. */
export function looksSecret(text: string): boolean {
  if (SECRET_WORDS.test(text)) return true;
  if (KEY_SHAPES.some((r) => r.test(text))) return true;
  for (const m of text.matchAll(/\b(?:\d[ -]?){13,19}\b/g)) {
    const digits = m[0].replace(/\D/g, "");
    if (digits.length >= 13 && digits.length <= 19 && luhn(digits)) return true;
  }
  return false;
}
