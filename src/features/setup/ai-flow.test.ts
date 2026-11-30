import { describe, expect, it } from "vitest";
import { aiScreenToOpen, kindForType } from "./ai-flow";

const base = {
  requested: null,
  teachWay: null,
  reviewed: false,
  finished: false,
  savedScreen: null,
} as const;

describe("aiScreenToOpen", () => {
  it("right after connecting, the choice comes first", () => {
    expect(aiScreenToOpen(base)).toBe("teach");
    expect(aiScreenToOpen({ ...base, savedScreen: "missed" })).toBe("teach");
  });

  it("an owner already in step 3's conversation isn't pulled back to the choice", () => {
    expect(aiScreenToOpen({ ...base, savedScreen: "chat" })).toBeNull();
  });

  it("Answer a few questions: setup as today", () => {
    expect(aiScreenToOpen({ ...base, teachWay: "questions" })).toBeNull();
  });

  it("Set up with your AI: back to the AI screen until reviewed", () => {
    expect(aiScreenToOpen({ ...base, teachWay: "ai" })).toBe("ai");
    expect(aiScreenToOpen({ ...base, teachWay: "ai", reviewed: true })).toBeNull();
  });

  it("links open their screen; other links open setup's usual screens", () => {
    expect(aiScreenToOpen({ ...base, teachWay: "questions", requested: "ai-paste" })).toBe(
      "ai-paste",
    );
    expect(aiScreenToOpen({ ...base, teachWay: "ai", requested: "missed" })).toBeNull();
    expect(aiScreenToOpen({ ...base, requested: "chat" })).toBeNull();
  });

  it("after setup, only the review (for what an AI adds later)", () => {
    const done = { ...base, finished: true, teachWay: "ai" as const, reviewed: true };
    expect(aiScreenToOpen(done)).toBeNull();
    expect(aiScreenToOpen({ ...done, requested: "ai-review" })).toBe("ai-review");
    expect(aiScreenToOpen({ ...done, requested: "teach" })).toBe("ai-review");
  });
});

describe("kindForType", () => {
  it("maps what the AI said to a kind", () => {
    expect(kindForType("Café")).toEqual({ kind: "food", words: "" });
    expect(kindForType("Café or restaurant")).toEqual({ kind: "food", words: "" });
    expect(kindForType("Hair salon")).toEqual({ kind: "beauty", words: "" });
    expect(kindForType("Yoga studio")).toEqual({ kind: "fitness", words: "" });
    expect(kindForType("Plumber")).toEqual({ kind: "services", words: "" });
    expect(kindForType("Flower shop")).toEqual({ kind: "shop", words: "" });
  });

  it("keeps the words for anything else", () => {
    expect(kindForType("Dog grooming van")).toEqual({ kind: "other", words: "Dog grooming van" });
  });
});
