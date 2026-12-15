import { describe, expect, it } from "vitest";
import {
  groundedDemoFacts,
  parseTellInput,
  PHOTO_TEXT_MAX,
  SENTENCE_MAX,
  ABUSE_ANSWERS_PER_DAY,
  demoFactsPrompt,
  demoFactsSchema,
  demoQuestionsPrompt,
  demoQuestionsSchema,
  isHeavyUse,
  isThinSentence,
  photoReadSchema,
  SAMPLE_CAFE,
  showsTryFirst,
  THIN_SENTENCE,
} from "./try-first";

// Try it first (board approved 15 Dec): the pure rules.
describe("isThinSentence", () => {
  it("asks for more when there's no detail to answer from", () => {
    for (const t of ["", "   ", "I sell stuff", "cakes", "We are a small business"]) {
      expect(isThinSentence(t)).toBe(true);
    }
  });
  it("lets a real sentence through", () => {
    for (const t of [
      "Fades $30, beard trim $15, walk-ins Tue–Sat, 123 Mill St.",
      "Custom cakes in Austin, from $45, order 3 days ahead, pickup only.",
      "I sell handmade candles online and ship anywhere in the US every week",
    ]) {
      expect(isThinSentence(t)).toBe(false);
    }
  });
  it("the words to ask for more", () => {
    expect(THIN_SENTENCE).toBe("Tell me a bit more: what you sell, a price, or when you're open.");
  });
});

describe("schemas", () => {
  it("three questions exactly", () => {
    expect(demoQuestionsSchema.safeParse({ questions: ["a", "b", "c"] }).success).toBe(true);
    expect(demoQuestionsSchema.safeParse({ questions: ["a", "b", "c", "d"] }).success).toBe(false);
  });
  it("facts have a kind from the known list", () => {
    expect(
      demoFactsSchema.safeParse({ facts: [{ title: "Prices", content: "$45", kind: "price" }] })
        .success,
    ).toBe(true);
    expect(
      demoFactsSchema.safeParse({ facts: [{ title: "x", content: "y", kind: "menu" }] }).success,
    ).toBe(false);
  });
  it("a photo read says whether it was readable", () => {
    expect(photoReadSchema.safeParse({ readable: false, lines: [] }).success).toBe(true);
  });
});

describe("prompts keep the owner's words as data", () => {
  it("the facts prompt quotes the sentence and forbids inventing", () => {
    const p = demoFactsPrompt("Custom cakes from $45");
    expect(p.prompt).toContain("Custom cakes from $45");
    expect(p.system.toLowerCase()).toContain("never");
  });
  it("the questions prompt is built from the facts", () => {
    const p = demoQuestionsPrompt([{ title: "Pickup", content: "Pickup only" }]);
    expect(p.prompt).toContain("Pickup only");
  });
});

describe("the sample café", () => {
  it("has its own facts and three questions", () => {
    expect(SAMPLE_CAFE.facts.length).toBeGreaterThanOrEqual(3);
    expect(SAMPLE_CAFE.questions).toHaveLength(3);
  });
});

describe("abuse flag and the link", () => {
  it("flags only past the daily threshold", () => {
    expect(ABUSE_ANSWERS_PER_DAY).toBe(30);
    expect(isHeavyUse(30)).toBe(false);
    expect(isHeavyUse(31)).toBe(true);
  });
  it("Try it first shows only before any account is connected", () => {
    expect(showsTryFirst([])).toBe(true);
    expect(showsTryFirst(["instagram"])).toBe(false);
  });
});

describe("groundedDemoFacts (review fix 1: nothing invented)", () => {
  const said = "Custom cakes in Austin, order 3 days ahead, pickup only";
  it("drops a fact whose price isn't in what the owner wrote", () => {
    const kept = groundedDemoFacts(
      [
        { title: "Prices", content: "Cakes from $40", kind: "price" },
        { title: "Ordering", content: "Order 3 days ahead", kind: "answer" },
        { title: "Pickup", content: "Pickup only", kind: "answer" },
      ],
      said,
    );
    expect(kept.map((f) => f.title)).toEqual(["Ordering", "Pickup"]);
  });
});

describe("parseTellInput (review fix 5: photos are longer)", () => {
  const line = "Chocolate cake six inch .. $45"; // 30 characters
  const photo = Array.from({ length: 20 }, () => line).join("\n");
  it("a sentence: up to 600 characters, thin ones ask for more", () => {
    expect(parseTellInput("Custom cakes from $45, pickup only")).toEqual({
      ok: true,
      text: "Custom cakes from $45, pickup only",
      source: "sentence",
    });
    expect(parseTellInput("I sell stuff")).toEqual({ ok: false, reason: "thin" });
  });
  it("too long is failed, not thin", () => {
    expect(parseTellInput("a ".repeat(400))).toEqual({ ok: false, reason: "failed" });
  });
  it("a price list photo's 20 lines are fine", () => {
    expect(photo.length).toBeGreaterThan(SENTENCE_MAX);
    expect(parseTellInput({ text: photo, source: "photo" })).toMatchObject({
      ok: true,
      source: "photo",
    });
  });
  it("a photo over its limit is failed", () => {
    expect(parseTellInput({ text: "x".repeat(PHOTO_TEXT_MAX + 1), source: "photo" })).toEqual({
      ok: false,
      reason: "failed",
    });
  });
});
