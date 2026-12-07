import { describe, expect, it } from "vitest";
import { stepBarLabel, stepItems, stepPhoneLine } from "./step-bar";

const LABELS = ["Connect", "See what you found", "First win"];

describe("stepItems", () => {
  it("keeps only the current step's label on a phone", () => {
    expect(stepItems(LABELS, 1).map((s) => s.labelOnPhone)).toEqual([true, false, false]);
    expect(stepItems(LABELS, 2).map((s) => s.labelOnPhone)).toEqual([false, true, false]);
  });

  it("marks steps before the current one done and after it next", () => {
    expect(stepItems(LABELS, 2).map((s) => s.state)).toEqual(["done", "current", "next"]);
    expect(stepItems(LABELS, 3).map((s) => s.n)).toEqual([1, 2, 3]);
  });
});

describe("stepPhoneLine", () => {
  it("says which step of how many, and its name", () => {
    expect(stepPhoneLine(LABELS, 1)).toBe("Step 1 of 3 · Connect");
    expect(stepPhoneLine(LABELS, 2)).toBe("Step 2 of 3 · See what you found");
  });

  it("says nothing when the step is out of range", () => {
    expect(stepPhoneLine(LABELS, 0)).toBe("");
  });
});

describe("stepBarLabel", () => {
  it("names the current step and how many there are", () => {
    expect(stepBarLabel(LABELS, 1)).toBe("Setup steps: step 1 of 3, Connect");
  });

  it("falls back to the plain name when the step is out of range", () => {
    expect(stepBarLabel(LABELS, 4)).toBe("Setup steps");
  });
});
