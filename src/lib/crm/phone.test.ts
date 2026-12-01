import { describe, expect, it } from "vitest";
import { phoneUpsert } from "./phone";

const agreed = {
  e164: "+15552018890",
  smsConsent: true,
  consentAt: "2026-12-02T10:14:00Z",
  source: "signup",
};
const declined = { ...agreed, smsConsent: false, consentAt: null };

describe("phoneUpsert (SMS consent to HighLevel, 2 Dec)", () => {
  it("no number: nothing", () => {
    expect(phoneUpsert(null, { name: "signed_up", details: {} })).toEqual({
      phone: null,
      smsDnd: null,
      fields: {},
    });
  });
  it("no consent: SMS blocked on every update", () => {
    const r = phoneUpsert(declined, { name: "trial_started", details: {} });
    expect(r.phone).toBe("+15552018890");
    expect(r.smsDnd).toEqual({ status: "active", message: "No SMS consent at sign-up" });
    expect(r.fields).toEqual({ waggle_sms_consent: "no" });
  });
  it("consent: allowed only right after ticking the box, otherwise left to HighLevel", () => {
    expect(
      phoneUpsert(agreed, { name: "phone_saved", details: { consent_changed: true } }).smsDnd,
    ).toEqual({
      status: "inactive",
    });
    expect(phoneUpsert(agreed, { name: "signed_up", details: {} }).smsDnd).toBeNull();
    expect(phoneUpsert(agreed, { name: "phone_saved", details: {} }).smsDnd).toBeNull();
    expect(phoneUpsert(agreed, { name: "signed_up", details: {} }).fields).toEqual({
      waggle_sms_consent: "yes · 2026-12-02T10:14:00Z · signup",
    });
  });
});
