import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  chargeDays,
  currentYearlyMonth,
  finalUsageWindow,
  lastChargeDay,
  latestYearlyMonth,
  waitsForMore,
  yearlyMonthWindows,
} from "./usage-windows";

const s = (iso: string) => Date.parse(iso) / 1000;

describe("finalUsageWindow (A1)", () => {
  const items = { data: [{ current_period_start: s("2027-01-12T00:00:00Z") }] };

  it("covers the last period up to when the plan ended", () => {
    expect(
      finalUsageWindow({
        trial_end: s("2026-12-10T00:00:00Z"),
        ended_at: s("2027-01-20T00:00:00Z"),
        items,
      }),
    ).toEqual({ start: s("2027-01-12T00:00:00Z"), end: s("2027-01-20T00:00:00Z") });
  });

  it("leaves a free month cancelled before its first invoice to trial_end", () => {
    expect(
      finalUsageWindow({
        trial_end: s("2027-01-25T00:00:00Z"),
        ended_at: s("2027-01-20T00:00:00Z"),
        items,
      }),
    ).toBeNull();
  });

  it("needs an end and a period start before it", () => {
    expect(finalUsageWindow({ ended_at: null, items })).toBeNull();
    expect(
      finalUsageWindow({ ended_at: s("2027-01-20T00:00:00Z"), items: { data: [{}] } }),
    ).toBeNull();
    expect(finalUsageWindow({ ended_at: s("2027-01-12T00:00:00Z"), items })).toBeNull();
  });
});

describe("addMonths", () => {
  it("keeps the day, or the month's last day", () => {
    expect(addMonths(new Date("2027-01-31T08:00:00Z"), 1).toISOString()).toBe(
      "2027-02-28T08:00:00.000Z",
    );
    expect(addMonths(new Date("2027-03-15T08:00:00Z"), -12).toISOString()).toBe(
      "2026-03-15T08:00:00.000Z",
    );
    expect(addMonths(new Date("2026-11-30T00:00:00Z"), 3).toISOString()).toBe(
      "2027-02-28T00:00:00.000Z",
    );
  });
});

describe("yearlyMonthWindows (A3)", () => {
  const end = new Date("2027-06-01T00:00:00Z");

  it("lists only finished months of the current year", () => {
    const w = yearlyMonthWindows(end, new Date("2026-08-15T00:00:00Z"));
    expect(w).toEqual([
      { start: s("2026-06-01T00:00:00Z"), end: s("2026-07-01T00:00:00Z") },
      { start: s("2026-07-01T00:00:00Z"), end: s("2026-08-01T00:00:00Z") },
    ]);
  });

  it("stops at eleven months: the renewal invoice takes the twelfth", () => {
    const w = yearlyMonthWindows(end, new Date("2027-06-01T00:00:00Z"));
    expect(w).toHaveLength(11);
    expect(w.at(-1)!.end).toBe(s("2027-05-01T00:00:00Z"));
  });

  it("is empty in the first month", () => {
    expect(yearlyMonthWindows(end, new Date("2026-06-20T00:00:00Z"))).toEqual([]);
  });
});

describe("latestYearlyMonth", () => {
  const periodEnd = new Date("2027-06-01T08:00:00Z");
  it("is the last finished month only, never the backlog", () => {
    expect(latestYearlyMonth(periodEnd, new Date("2026-09-15T00:00:00Z"))).toEqual({
      start: Date.parse("2026-08-01T08:00:00Z") / 1000,
      end: Date.parse("2026-09-01T08:00:00Z") / 1000,
    });
  });
  it("is null in the first month", () => {
    expect(latestYearlyMonth(periodEnd, new Date("2026-06-20T00:00:00Z"))).toBeNull();
  });
});

describe("charged through: whole days, each charged once", () => {
  const ms = (iso: string) => Date.parse(iso);

  it("a renewal mid-day stops the day before; the next charge starts on that day", () => {
    // Renewals at 08:00 on the 12th: Dec 12 – Jan 11, then Jan 12 – Feb 11. Jan 12 once.
    const first = chargeDays(
      "2026-12-11",
      "2026-11-12",
      lastChargeDay("invoice", ms("2027-01-12T08:00:00Z")),
    );
    expect(first).toEqual({ from: "2026-12-12", to: "2027-01-11" });
    const next = chargeDays(
      first!.to,
      "2027-01-12",
      lastChargeDay("invoice", ms("2027-02-12T08:00:00Z")),
    );
    expect(next).toEqual({ from: "2027-01-12", to: "2027-02-11" });
  });

  it("a period ending exactly at midnight stops the day before too", () => {
    expect(lastChargeDay("invoice", ms("2027-01-12T00:00:00Z"))).toBe("2027-01-11");
    expect(lastChargeDay("monthly", ms("2027-01-12T00:00:00Z"))).toBe("2027-01-11");
  });

  it("a plan that ended includes its last day", () => {
    expect(lastChargeDay("final", ms("2027-03-20T10:00:00Z"))).toBe("2027-03-20");
    expect(lastChargeDay("trial_end", ms("2027-03-20T00:00:00Z"))).toBe("2027-03-19");
  });

  it("a failed month isn't skipped: the date didn't move, so the next charge covers it", () => {
    // Charged through Feb 11; the Mar 12 renewal failed; the cancel on Mar 20 charges both.
    expect(
      chargeDays("2027-02-11", "2027-02-12", lastChargeDay("final", ms("2027-03-20T10:00:00Z"))),
    ).toEqual({
      from: "2027-02-12",
      to: "2027-03-20",
    });
  });

  it("never charged: starts at the charge's own first day", () => {
    expect(chargeDays(null, "2027-01-12", "2027-02-11")).toEqual({
      from: "2027-01-12",
      to: "2027-02-11",
    });
  });

  it("nothing left when an earlier charge already went past it", () => {
    expect(chargeDays("2027-02-11", "2027-01-12", "2027-02-11")).toBeNull();
    expect(chargeDays("2027-03-01", "2027-01-12", "2027-02-11")).toBeNull();
  });

  it("never asks Zernio for more than 366 days", () => {
    expect(chargeDays("2024-01-01", "2024-01-02", "2027-02-11")).toEqual({
      from: "2026-02-11",
      to: "2027-02-11",
    });
  });

  it("addDays crosses months and years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  });
});

describe("waitsForMore: under $1 on its own invoice waits", () => {
  it("a renewal in draft always gets its lines", () => {
    expect(waitsForMore("invoice", false, 12)).toBe(false);
  });
  it("a yearly month or a finalized renewal under $1 waits", () => {
    expect(waitsForMore("monthly", true, 99)).toBe(true);
    expect(waitsForMore("invoice", true, 50)).toBe(true);
    expect(waitsForMore("monthly", true, 100)).toBe(false);
  });
  it("a plan that ended is always charged", () => {
    expect(waitsForMore("final", true, 12)).toBe(false);
    expect(waitsForMore("trial_end", true, 12)).toBe(false);
  });
});

describe("currentYearlyMonth (Your plan card)", () => {
  const periodEnd = new Date("2027-06-01T08:00:00Z");
  it("is the month now is in, ending when it's charged", () => {
    expect(currentYearlyMonth(periodEnd, new Date("2026-09-15T00:00:00Z"))).toEqual({
      start: Date.parse("2026-09-01T08:00:00Z") / 1000,
      end: Date.parse("2026-10-01T08:00:00Z") / 1000,
    });
  });
  it("is the twelfth month near the renewal", () => {
    expect(currentYearlyMonth(periodEnd, new Date("2027-05-20T00:00:00Z"))!.end).toBe(
      Date.parse("2027-06-01T08:00:00Z") / 1000,
    );
  });
  it("is null outside the year", () => {
    expect(currentYearlyMonth(periodEnd, new Date("2027-07-01T00:00:00Z"))).toBeNull();
  });
});
