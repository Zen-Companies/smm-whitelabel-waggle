import { describe, expect, it } from "vitest";
import { startOfDayIn, validTimeZone, wallDateIn, wallTimeToUtc } from "./zone";

describe("the viewer's day", () => {
  it("starts at local midnight", () => {
    // 15:30 UTC = 23:30 in Manila, same day there.
    expect(startOfDayIn(new Date("2026-10-30T15:30:00Z"), "Asia/Manila").toISOString()).toBe(
      "2026-10-29T16:00:00.000Z",
    );
    // 17:00 UTC = 01:00 next day in Manila: a new day already.
    expect(startOfDayIn(new Date("2026-10-30T17:00:00Z"), "Asia/Manila").toISOString()).toBe(
      "2026-10-30T16:00:00.000Z",
    );
    // 03:00 UTC = 23:00 the day before in New York (EDT, -4).
    expect(startOfDayIn(new Date("2026-10-30T03:00:00Z"), "America/New_York").toISOString()).toBe(
      "2026-10-29T04:00:00.000Z",
    );
    expect(startOfDayIn(new Date("2026-10-30T15:30:00Z"), "UTC").toISOString()).toBe(
      "2026-10-30T00:00:00.000Z",
    );
  });

  it("handles a daylight-saving change during the day", () => {
    // New York falls back on 1 Nov 2026 at 02:00 EDT; midnight that day was still EDT (-4).
    expect(startOfDayIn(new Date("2026-11-01T18:00:00Z"), "America/New_York").toISOString()).toBe(
      "2026-11-01T04:00:00.000Z",
    );
  });

  it("only accepts real zones", () => {
    expect(validTimeZone("Asia/Manila")).toBe("Asia/Manila");
    expect(validTimeZone("Not/AZone")).toBe("UTC");
    expect(validTimeZone(undefined)).toBe("UTC");
  });
});

describe("wall times in a zone", () => {
  it("knows the local calendar day and weekday", () => {
    // 03:00 UTC on Saturday 2 Jan 2027 is still Friday 1 Jan in New York (EST, -5).
    expect(wallDateIn(new Date("2027-01-02T03:00:00Z"), "America/New_York")).toEqual({
      year: 2027,
      month: 1,
      day: 1,
      weekday: 5,
    });
    expect(wallDateIn(new Date("2027-01-02T03:00:00Z"), "Asia/Manila").weekday).toBe(6);
  });

  it("turns a local wall time into UTC, with the daylight saving of that day", () => {
    // 10:00 in New York: EST (-5) in January, EDT (-4) in July.
    expect(
      wallTimeToUtc({ year: 2027, month: 1, day: 15, hour: 10 }, "America/New_York").toISOString(),
    ).toBe("2027-01-15T15:00:00.000Z");
    expect(
      wallTimeToUtc({ year: 2027, month: 7, day: 15, hour: 10 }, "America/New_York").toISOString(),
    ).toBe("2027-07-15T14:00:00.000Z");
    // The day after the spring change (14 Mar 2027) is already EDT.
    expect(
      wallTimeToUtc({ year: 2027, month: 3, day: 15, hour: 10 }, "America/New_York").toISOString(),
    ).toBe("2027-03-15T14:00:00.000Z");
    // Days past the month's end roll over; Manila has no daylight saving.
    expect(
      wallTimeToUtc({ year: 2027, month: 1, day: 32, hour: 10 }, "Asia/Manila").toISOString(),
    ).toBe("2027-02-01T02:00:00.000Z");
  });
});
