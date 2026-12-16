import { describe, expect, it } from "vitest";
import {
  COMMON_COUNTRY_COUNT,
  COUNTRIES,
  countryOf,
  flagOf,
  formatPhone,
  normalizePhone,
  PHONE_ERRORS,
} from "./phone";

describe("normalizePhone (mobile at sign-up, 2 Dec)", () => {
  it("+1 numbers: 10 digits, punctuation and a leading 1 are fine", () => {
    expect(normalizePhone("US", "(555) 201-8890")).toEqual({ ok: true, e164: "+15552018890" });
    expect(normalizePhone("US", "1 555 201 8890")).toEqual({ ok: true, e164: "+15552018890" });
    expect(normalizePhone("CA", "416.555.0199")).toEqual({ ok: true, e164: "+14165550199" });
  });
  it("a number typed with its own + wins over the picker", () => {
    expect(normalizePhone("US", "+63 917 555 0101")).toEqual({ ok: true, e164: "+639175550101" });
    expect(normalizePhone("US", "0044 7700 900123")).toEqual({ ok: true, e164: "+447700900123" });
  });
  it("drops a trunk 0 outside +1", () => {
    expect(normalizePhone("PH", "0917 555 0101")).toEqual({ ok: true, e164: "+639175550101" });
    expect(normalizePhone("GB", "07700 900123")).toEqual({ ok: true, e164: "+447700900123" });
  });
  it("says what's wrong", () => {
    expect(normalizePhone("US", "")).toEqual({ ok: false, error: PHONE_ERRORS.missing });
    expect(normalizePhone("US", "555 20")).toEqual({ ok: false, error: PHONE_ERRORS.short });
    expect(normalizePhone("US", "555 201 8890 12")).toEqual({
      ok: false,
      error: PHONE_ERRORS.long,
    });
    expect(normalizePhone("US", "055 201 8890")).toEqual({
      ok: false,
      error: PHONE_ERRORS.invalid,
    });
    expect(normalizePhone("US", "call me")).toEqual({ ok: false, error: PHONE_ERRORS.invalid });
    expect(normalizePhone("PH", "12")).toEqual({ ok: false, error: PHONE_ERRORS.short });
  });
  it("shows a +1 number the US way, others as stored", () => {
    expect(formatPhone("+15552018890")).toBe("+1 (555) 201-8890");
    expect(formatPhone("+639175550101")).toBe("+639175550101");
  });
  it("flags", () => {
    expect(flagOf("US")).toBe("🇺🇸");
    expect(flagOf("ph")).toBe("🇵🇭");
  });
});

describe("every country in the picker (TestFi, 16 Dec)", () => {
  it("keeps today's common countries first, US on top, then every other country A to Z", () => {
    expect(COUNTRIES[0]!.code).toBe("US");
    expect(COUNTRIES.slice(0, COMMON_COUNTRY_COUNT).map((c) => c.code)).toEqual([
      "US",
      "CA",
      "PH",
      "GB",
      "AU",
      "NZ",
      "IE",
      "MX",
      "PR",
      "IN",
      "SG",
      "MY",
      "AE",
      "ZA",
      "DE",
      "FR",
      "ES",
      "IT",
      "NL",
      "BR",
    ]);
    const plain = (n: string) =>
      n
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/^(British|U\.S\.) /, "")
        .toLowerCase();
    const rest = COUNTRIES.slice(COMMON_COUNTRY_COUNT).map((c) => plain(c.name));
    expect(rest).toEqual([...rest].sort());
    expect(COUNTRIES.length).toBeGreaterThan(200);
  });

  it("each country once, with a two-letter code and a 1–4 digit calling code", () => {
    const codes = COUNTRIES.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of COUNTRIES) {
      expect(c.code).toMatch(/^[A-Z]{2}$/);
      expect(c.dial).toMatch(/^[1-9]\d{0,3}$/);
    }
  });

  it("testers from anywhere can sign up: e.g. Türkiye, Nigeria, Kenya, Pakistan, Brazil", () => {
    expect(countryOf("TR").dial).toBe("90");
    expect(countryOf("NG").dial).toBe("234");
    expect(normalizePhone("TR", "0532 123 45 67")).toEqual({ ok: true, e164: "+905321234567" });
    expect(normalizePhone("KE", "0712 345678")).toEqual({ ok: true, e164: "+254712345678" });
    expect(normalizePhone("PK", "0300 1234567")).toEqual({ ok: true, e164: "+923001234567" });
  });
});
