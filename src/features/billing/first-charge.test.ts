import { describe, expect, it } from "vitest";
import { BUSINESS_ZONE_DEFAULT, businessZone, firstChargeAt } from "./first-charge";

// The first charge (Febron, 3 Dec): when the free days end, the full 30 days (Checkout says
// "30 days free", not 27).

describe("firstChargeAt", () => {
  it("is when the free days end: 30 days after the start", () => {
    expect(
      firstChargeAt({ start: new Date("2027-01-04T15:00:00Z"), freeDays: 30 }).toISOString(),
    ).toBe("2027-02-03T15:00:00.000Z");
  });

  it("longer free months (a friend's month, a promotion) count to their own end", () => {
    expect(
      firstChargeAt({ start: new Date("2027-01-04T15:00:00Z"), freeDays: 60 }).toISOString(),
    ).toBe("2027-03-05T15:00:00.000Z");
  });

  it("never before the start", () => {
    const start = new Date("2027-01-04T15:00:00Z");
    expect(firstChargeAt({ start, freeDays: -3 }).getTime()).toBe(start.getTime());
  });
});

describe("businessZone", () => {
  it("the first real zone, else US Eastern", () => {
    expect(businessZone("UTC", "Asia/Manila")).toBe("Asia/Manila");
    expect(businessZone(null, "UTC")).toBe(BUSINESS_ZONE_DEFAULT);
  });
});
