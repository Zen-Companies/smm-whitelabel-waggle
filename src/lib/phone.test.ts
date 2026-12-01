import { describe, expect, it } from "vitest";
import { flagOf, formatPhone, normalizePhone, PHONE_ERRORS } from "./phone";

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
