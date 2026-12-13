import { describe, expect, it } from "vitest";
import { addMonths, finalUsageWindow, uncoveredStart, yearlyMonthWindows } from "./usage-windows";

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

describe("uncoveredStart", () => {
  const year = { start: s("2026-06-01T00:00:00Z"), end: s("2027-06-01T00:00:00Z") };

  it("starts after the monthly charges already settled", () => {
    const months = yearlyMonthWindows(
      new Date("2027-06-01T00:00:00Z"),
      new Date("2027-06-01T00:00:00Z"),
    );
    expect(uncoveredStart(year, months)).toBe(s("2027-05-01T00:00:00Z"));
  });

  it("ignores charges outside the window", () => {
    expect(uncoveredStart(year, [{ start: 0, end: year.start }])).toBe(year.start);
  });

  it("is null when everything is covered", () => {
    expect(uncoveredStart(year, [year])).toBeNull();
  });
});
