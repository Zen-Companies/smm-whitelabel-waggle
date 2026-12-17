import { describe, expect, it } from "vitest";
import { ABUSE_ANSWERS_PER_DAY, isHeavyUse, showsTryFirst } from "./try-first";

describe("the heavy-use flag and the card", () => {
  it("flags only past the daily threshold", () => {
    expect(ABUSE_ANSWERS_PER_DAY).toBe(30);
    expect(isHeavyUse(30)).toBe(false);
    expect(isHeavyUse(31)).toBe(true);
  });
  it("the card shows only before any account is connected", () => {
    expect(showsTryFirst([])).toBe(true);
    expect(showsTryFirst(["instagram"])).toBe(false);
  });
});
