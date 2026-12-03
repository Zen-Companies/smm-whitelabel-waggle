import { describe, expect, it, vi } from "vitest";
import type { OwnerFacts } from "./facts-assemble";

vi.mock("server-only", () => ({}));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn() }));

import { countDay, countRealEvents, formatSummary, summaryDue, yesterdayOf, type DayCounts } from "./summary";

describe("summaryDue", () => {
  it("is false at 08:59 New York, true at 09:00", () => {
    expect(summaryDue(new Date("2026-12-03T13:59:00Z"), null)).toEqual({ due: false, day: "2026-12-03" });
    expect(summaryDue(new Date("2026-12-03T14:00:00Z"), null)).toEqual({ due: true, day: "2026-12-03" });
  });
  it("is false again once that day is sent, true the next day", () => {
    expect(summaryDue(new Date("2026-12-03T20:00:00Z"), "2026-12-03").due).toBe(false);
    expect(summaryDue(new Date("2026-12-04T14:00:00Z"), "2026-12-03")).toEqual({ due: true, day: "2026-12-04" });
  });
  it("follows the DST change (US clocks spring forward on 14 Mar 2027; 8 Mar 2027 is still EST)", () => {
    expect(summaryDue(new Date("2027-03-08T13:59:00Z"), null).due).toBe(false);
    expect(summaryDue(new Date("2027-03-08T14:00:00Z"), null)).toEqual({ due: true, day: "2027-03-08" });
    // 14 Mar is EDT: 09:00 = 13:00Z.
    expect(summaryDue(new Date("2027-03-14T12:59:00Z"), null).due).toBe(false);
    expect(summaryDue(new Date("2027-03-14T13:00:00Z"), null)).toEqual({ due: true, day: "2027-03-14" });
  });
});

describe("yesterdayOf", () => {
  it("is the previous New York day", () => {
    const y = yesterdayOf("2026-12-03");
    expect(y.label).toBe("2 Dec");
    expect(y.start.toISOString()).toBe("2026-12-02T05:00:00.000Z");
    expect(y.end.toISOString()).toBe("2026-12-03T05:00:00.000Z");
  });
  it("handles the DST day", () => {
    const y = yesterdayOf("2027-03-15");
    expect(y.start.toISOString()).toBe("2027-03-14T05:00:00.000Z");
    expect(y.end.toISOString()).toBe("2027-03-15T04:00:00.000Z");
  });
});

const counts: DayCounts = {
  signups: 9,
  connected: 6,
  setupDone: 4,
  checkoutOpened: 3,
  paid: 1,
  dropOffs: { never_connected: 3, empty_scan: 1, quit_setup: 2, left_checkout: 2, trial_cancelled: 0 },
  wentQuiet: 5,
  topSource: { name: "meta carousel-1", count: 4 },
  offerOk: true,
};

describe("formatSummary", () => {
  it("writes the exact copy", () => {
    expect(formatSummary("2 Dec", counts)).toBe(
      [
        "Waggle yesterday (2 Dec)",
        "Sign-ups 9 · connected 6 · finished setup 4 · opened checkout 3 · paid 1",
        "Drop-offs: never connected 3, empty scan 1, quit setup 2, left checkout 2, cancelled 0, charge failed 0, went quiet 5",
        "Top source: meta carousel-1 (4)",
        "Offer: site and app match ✓",
      ].join("\n"),
    );
  });
  it("flags a mismatch and leaves the offer line out when unknown", () => {
    expect(formatSummary("2 Dec", { ...counts, offerOk: false })).toContain(
      "Offer: site and app don't match ✗",
    );
    expect(formatSummary("2 Dec", { ...counts, offerOk: null })).not.toContain("Offer:");
  });
});

const facts = (o: Partial<OwnerFacts>): OwnerFacts => ({
  userId: "u",
  organizationId: null,
  tenantId: null,
  business: null,
  plan: null,
  source: null,
  signedUpAt: "2026-12-02T15:00:00Z",
  connectStartedAt: null,
  connectedAt: null,
  scanFinishedAt: null,
  missedCount: null,
  setupPassed: false,
  setupDone: false,
  setupScreen: null,
  lastActivityAt: "2026-12-02T15:00:00Z",
  checkoutOpenedAt: null,
  checkoutExpiredAt: null,
  cardAddedAt: null,
  billingStatus: null,
  trialCanceledAt: null,
  firstChargeFailedAt: null,
  isInternal: false,
  ...o,
});

describe("countDay", () => {
  const { start, end } = yesterdayOf("2026-12-03");
  const extra = { paid: 2, wentQuiet: 1, offerOk: null, dropOffs: { quit_setup: 1 } };
  it("counts the day's sign-ups and how far they got, skipping internal and other days", () => {
    const meta = { utmSource: "meta", utmCampaign: null, utmContent: "ad-a" };
    const c = countDay(
      [
        facts({ userId: "a", connectedAt: "2026-12-02T15:05:00Z", setupDone: true, checkoutOpenedAt: "x", source: meta }),
        // Connected, so setup passed, but never finished: not "finished setup".
        facts({ userId: "b", connectedAt: "2026-12-02T16:00:00Z", setupPassed: true, source: meta }),
        facts({ userId: "c", source: { utmSource: "google", utmCampaign: null, utmContent: null } }),
        facts({ userId: "d", isInternal: true, connectedAt: "2026-12-02T15:05:00Z" }),
        facts({ userId: "e", signedUpAt: "2026-12-01T15:00:00Z" }),
        facts({ userId: "f", signedUpAt: "2026-12-03T05:00:00Z" }),
      ],
      start,
      end,
      extra,
    );
    expect(c).toEqual({
      signups: 3,
      connected: 2,
      setupDone: 1,
      checkoutOpened: 1,
      paid: 2,
      dropOffs: { quit_setup: 1 },
      wentQuiet: 1,
      topSource: { name: "meta ad-a", count: 2 },
      offerOk: null,
    });
  });
  it("has no top source when nobody has one", () => {
    expect(countDay([facts({})], start, end, extra).topSource).toBeNull();
  });
});

describe("countRealEvents", () => {
  const ignoredOrg = "50a831c3-195f-4daf-80dd-c1fb4ff479f1";
  const input = {
    paidOrgIds: ["real", "staff", "zen", "test", ignoredOrg],
    orgOwners: [
      { organization_id: "real", user_id: "u-real" },
      { organization_id: "staff", user_id: "u-staff" },
      { organization_id: "zen", user_id: "u-zen" },
      { organization_id: "test", user_id: "u-test" },
      { organization_id: ignoredOrg, user_id: "u-ign" },
    ],
    quiet: [
      { user_id: "u-real", organization_id: "real" },
      { user_id: "u-staff", organization_id: "staff" },
      { user_id: "u-zen", organization_id: "zen" },
      { user_id: "u-test", organization_id: "test" },
      { user_id: "u-ign", organization_id: ignoredOrg },
    ],
    staffUserIds: new Set(["u-staff"]),
    testOrgIds: new Set(["test"]),
    emails: new Map([
      ["u-real", "owner@bakery.com"],
      ["u-zen", "Someone@ZenCompaniesInc.com"],
    ]),
  };
  it("counts only real owners for paid and went quiet", () => {
    expect(countRealEvents(input)).toEqual({ paid: 1, wentQuiet: 1 });
  });
});
