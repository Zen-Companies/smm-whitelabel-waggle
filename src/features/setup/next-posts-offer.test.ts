import { describe, expect, it } from "vitest";
import {
  dayMonthIn,
  offerHeadline,
  offerPlatforms,
  offerSchedule,
  scheduleLine,
} from "./next-posts-offer";

describe("the offer's schedule line (board RQuietOffer, Option A)", () => {
  it("all on the same weekday and time: Every Wednesday at 8 PM", () => {
    const times = [
      { day: "2026-12-09", time: "20:00" },
      { day: "2026-12-16", time: "20:00" },
      { day: "2026-12-23", time: "20:00" },
    ];
    expect(scheduleLine(times, true)).toBe("Every Wednesday at 8 PM, starting 9 Dec");
    expect(scheduleLine(times, false)).toBe("Every Wednesday at 8 PM, starting 9 Dec");
  });
  it("keeps the minutes when there are some", () => {
    const times = [
      { day: "2026-12-08", time: "07:30" },
      { day: "2026-12-15", time: "07:30" },
    ];
    expect(scheduleLine(times, true)).toBe("Every Tuesday at 7:30 AM, starting 8 Dec");
  });
  it("two weekdays: Tuesdays and Fridays, in weekday order, from the first day", () => {
    const times = [
      { day: "2026-12-11", time: "09:00" },
      { day: "2026-12-08", time: "07:00" },
      { day: "2026-12-15", time: "08:00" },
    ];
    expect(scheduleLine(times, true)).toBe(
      "Tuesdays and Fridays at your best hours, starting 8 Dec",
    );
    expect(scheduleLine(times, false)).toBe("Tuesdays and Fridays at good hours, starting 8 Dec");
  });
  it("one weekday at different times: Wednesdays at your best hours", () => {
    const times = [
      { day: "2026-12-09", time: "20:00" },
      { day: "2026-12-16", time: "19:00" },
    ];
    expect(scheduleLine(times, true)).toBe("Wednesdays at your best hours, starting 9 Dec");
  });
  it("otherwise: 3 posts from the first day", () => {
    const times = [
      { day: "2026-12-08", time: "07:00" },
      { day: "2026-12-10", time: "12:00" },
      { day: "2026-12-12", time: "10:00" },
    ];
    expect(scheduleLine(times, true)).toBe("3 posts from 8 Dec, at your best hours");
    expect(scheduleLine(times, false)).toBe("3 posts from 8 Dec, at good hours");
  });
  it("never lists the dates (no 'Wed 9 · 16 · 23 Dec')", () => {
    const line = scheduleLine(
      [
        { day: "2026-12-09", time: "20:00" },
        { day: "2026-12-16", time: "20:00" },
      ],
      true,
    );
    expect(line).not.toMatch(/16/);
  });
  it("crosses the year with the first day's month", () => {
    const times = [
      { day: "2026-12-30", time: "08:00" },
      { day: "2027-01-06", time: "08:00" },
    ];
    expect(scheduleLine(times, true)).toBe("Every Wednesday at 8 AM, starting 30 Dec");
  });
  it("nothing to schedule: empty", () => {
    expect(scheduleLine([], true)).toBe("");
  });
});

describe("the schedule line for the saved posts", () => {
  const post = (day: string, claimedAt: string | null = null) => ({
    day,
    time: "20:00",
    bestHours: true,
    claimedAt,
    claim: null,
    postStatus: claimedAt ? "published" : null,
  });
  it("leaves out the ones that went out already", () => {
    expect(
      offerSchedule([
        post("2026-12-08", "2026-12-04T10:00:00Z"),
        post("2026-12-09"),
        post("2026-12-16"),
      ]),
    ).toBe("Every Wednesday at 8 PM, starting 9 Dec");
  });
  it("all gone: says all of them", () => {
    const at = "2026-12-04T10:00:00Z";
    expect(offerSchedule([post("2026-12-09", at), post("2026-12-16", at)])).toBe(
      "Every Wednesday at 8 PM, starting 9 Dec",
    );
  });
});

describe("the first charge day, as the offer says it", () => {
  it("'8 Jan' in the owner's zone", () => {
    expect(dayMonthIn(new Date("2027-01-08T15:00:00Z"), "America/New_York")).toBe("8 Jan");
    // 02:00 UTC on 9 Jan is still 8 Jan in New York.
    expect(dayMonthIn(new Date("2027-01-09T02:00:00Z"), "America/New_York")).toBe("8 Jan");
    expect(dayMonthIn(new Date("2027-09-01T12:00:00Z"), "UTC")).toBe("1 Sep");
  });
  it("a bad zone falls back to UTC", () => {
    expect(dayMonthIn(new Date("2027-01-08T15:00:00Z"), "Not/AZone")).toBe("8 Jan");
  });
});

describe("the offer's platform tiles", () => {
  it("connected ones first with ✓, then Instagram and TikTok to add", () => {
    expect(offerPlatforms(["facebook"], "next-posts")).toEqual([
      { platform: "facebook", connected: true, href: null },
      {
        platform: "instagram",
        connected: false,
        href: "/connect-more?from=next-posts&connect=instagram",
      },
      {
        platform: "tiktok",
        connected: false,
        href: "/connect-more?from=next-posts&connect=tiktok",
      },
    ]);
  });
  it("an account connected is never offered again; others connected aren't shown", () => {
    expect(
      offerPlatforms(["instagram", "facebook", "facebook", "tiktok"], "next-posts").map((p) => [
        p.platform,
        p.connected,
      ]),
    ).toEqual([
      ["facebook", true],
      ["instagram", true],
      ["tiktok", true],
    ]);
    expect(offerPlatforms(["instagram", "threads"], "x").map((p) => p.platform)).toEqual([
      "instagram",
      "tiktok",
    ]);
  });
});

describe("the offer's headline", () => {
  it("names how many go out", () => {
    expect(offerHeadline(3)).toBe("Let these 3 go out on their own");
    expect(offerHeadline(2)).toBe("Let these 2 go out on their own");
    expect(offerHeadline(1)).toBe("Let this one go out on its own");
  });
});
