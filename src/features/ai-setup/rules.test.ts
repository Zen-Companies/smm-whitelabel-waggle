import { describe, expect, it } from "vitest";
import { aiSetupIsOpen, mergeLines } from "./rules";

describe("aiSetupIsOpen: add_answer waits to be checked", () => {
  const row = { teach_way: null, setup_done_at: null, ai_setup_reviewed_at: null };
  it("only while the AI way is chosen and not reviewed", () => {
    expect(aiSetupIsOpen({ ...row, teach_way: "ai" })).toBe(true);
    expect(aiSetupIsOpen({ ...row, teach_way: "ai", ai_setup_reviewed_at: "2026-11-30" })).toBe(
      false,
    );
    expect(aiSetupIsOpen({ ...row, teach_way: "questions" })).toBe(false);
    // A brand that never chose (older brands, or setup in progress): straight to business info.
    expect(aiSetupIsOpen(row)).toBe(false);
    expect(aiSetupIsOpen(null)).toBe(false);
  });
});

describe("mergeLines", () => {
  it("adds new items under an existing list without repeating one", () => {
    expect(mergeLines("Flat white: $4.50\nLatte: $5", ["latte: $6", "Mocha: $5.50"])).toBe(
      "Flat white: $4.50\nLatte: $5\nMocha: $5.50",
    );
    expect(mergeLines("", ["Scones"])).toBe("Scones");
  });
});
