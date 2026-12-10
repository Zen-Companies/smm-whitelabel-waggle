import { describe, expect, it } from "vitest";
import { DETAILS_MAX, detailsBudget } from "./listing-run";

describe("Google lookups per search (4 per business, owner 10 Dec)", () => {
  it("allows 4 lookups per business", () => {
    expect(DETAILS_MAX).toBe(4);
  });

  it("first search opens up to 3 and keeps 1 for Search again", () => {
    expect(detailsBudget(0, true)).toBe(3);
  });

  it("Search again uses what's left, up to 3", () => {
    expect(detailsBudget(3, false)).toBe(1);
    expect(detailsBudget(1, false)).toBe(3);
    expect(detailsBudget(4, false)).toBe(0);
  });

  it("never goes below zero", () => {
    expect(detailsBudget(4, true)).toBe(0);
  });
});
