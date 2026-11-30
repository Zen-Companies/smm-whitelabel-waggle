import { describe, expect, it } from "vitest";
import {
  BUSINESS_ZONE_DEFAULT,
  businessZone,
  checkoutTrialEnd,
  firstChargeAt,
} from "./first-charge";

// The first charge (Jason, 30 Nov): two days before the free month ends; a Saturday or Sunday
// moves it to the Friday before. In the business's time zone (US Eastern by default), at 10:00.

const NY = "America/New_York";
const at = (iso: string) => new Date(iso);
const charge = (startIso: string, days: number, zone = NY) =>
  firstChargeAt({ start: at(startIso), freeDays: days, timeZone: zone }).toISOString();

describe("firstChargeAt", () => {
  it("is two days before the free month ends, at 10:00 business time", () => {
    // Mon 4 Jan 2027 10:00 New York + 30 days = Wed 3 Feb; two days before: Mon 1 Feb (EST, -5).
    expect(charge("2027-01-04T15:00:00Z", 30)).toBe("2027-02-01T15:00:00.000Z");
  });

  it("a Saturday moves to the Friday before", () => {
    // Ends Mon 8 Feb 2027 → Sat 6 Feb → Fri 5 Feb.
    expect(charge("2027-01-09T15:00:00Z", 30)).toBe("2027-02-05T15:00:00.000Z");
  });

  it("a Sunday moves to the Friday before", () => {
    // Ends Tue 9 Feb 2027 → Sun 7 Feb → Fri 5 Feb.
    expect(charge("2027-01-10T15:00:00Z", 30)).toBe("2027-02-05T15:00:00.000Z");
  });

  it("counts days in the business's zone, not UTC", () => {
    // Thu 7 Jan 2027 01:00 UTC is Wed 6 Jan in New York (ends Fri 5 Feb → Wed 3 Feb) but Thu 7 Jan
    // in Manila (ends Sat 6 Feb → Thu 4 Feb).
    expect(charge("2027-01-07T01:00:00Z", 30)).toBe("2027-02-03T15:00:00.000Z");
    // Manila (+8, no daylight saving): Thu 4 Feb 10:00 there is 02:00 UTC.
    expect(charge("2027-01-07T01:00:00Z", 30, "Asia/Manila")).toBe("2027-02-04T02:00:00.000Z");
  });

  it("uses the daylight saving of the charge day", () => {
    // Starts in EST (Sat 20 Feb 2027), ends Mon 22 Mar in EDT → Sat 20 Mar → Fri 19 Mar 10:00 EDT.
    expect(charge("2027-02-20T15:00:00Z", 30)).toBe("2027-03-19T14:00:00.000Z");
    // And back: starts in EDT (Fri 15 Oct 2027), ends Sun 14 Nov in EST → Fri 12 Nov 10:00 EST.
    expect(charge("2027-10-15T14:00:00Z", 30)).toBe("2027-11-12T15:00:00.000Z");
  });

  it("longer free months (a friend's month, a promotion) count from their own end", () => {
    // 60 days from Mon 4 Jan 2027 = Fri 5 Mar → Wed 3 Mar.
    expect(charge("2027-01-04T15:00:00Z", 60)).toBe("2027-03-03T15:00:00.000Z");
  });

  it("is always a weekday, before the free month's own end, 1 to 5 days before it", () => {
    for (let i = 0; i < 400; i++) {
      const start = new Date(Date.UTC(2027, 0, 1) + i * 37 * 3_600_000);
      const c = firstChargeAt({ start, freeDays: 30, timeZone: NY });
      const end = start.getTime() + 30 * 86_400_000;
      const before = (end - c.getTime()) / 86_400_000;
      expect(before).toBeGreaterThan(1);
      expect(before).toBeLessThan(5);
      // 10:00 New York is 14:00 or 15:00 UTC: the same calendar day.
      expect([1, 2, 3, 4, 5]).toContain(c.getUTCDay());
    }
  });
});

describe("checkoutTrialEnd", () => {
  const now = at("2027-01-04T15:00:00Z");

  it("is the first charge as a Unix time for Stripe Checkout's subscription_data.trial_end", () => {
    expect(checkoutTrialEnd({ now, freeDays: 30, timeZone: NY })).toBe(
      Date.parse("2027-02-01T15:00:00Z") / 1000,
    );
  });

  it("null when the charge would be too soon (Stripe needs 48 hours; a session stays open a day)", () => {
    expect(checkoutTrialEnd({ now, freeDays: 4, timeZone: NY })).toBeNull();
    expect(checkoutTrialEnd({ now, freeDays: 0, timeZone: NY })).toBeNull();
  });
});

describe("businessZone", () => {
  it("the first real zone given, else US Eastern", () => {
    expect(BUSINESS_ZONE_DEFAULT).toBe(NY);
    expect(businessZone("Asia/Manila", "Europe/London")).toBe("Asia/Manila");
    expect(businessZone("UTC", null, "Europe/London")).toBe("Europe/London");
    expect(businessZone("Not/AZone", undefined, "UTC")).toBe(NY);
    expect(businessZone()).toBe(NY);
  });
});
