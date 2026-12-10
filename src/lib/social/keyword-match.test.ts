import { describe, expect, it } from "vitest";
import { matchedKeyword } from "./keyword-match";

describe("matchedKeyword (decision 8: whole word, any case)", () => {
  it("matches the word whole, in any letter case", () => {
    for (const c of ["BOOK", "book!", "Book pls", "I want to book"]) {
      expect(matchedKeyword(c, ["BOOK"], "word")).toBe("BOOK");
    }
  });
  it("doesn't match a longer word", () => {
    expect(matchedKeyword("booking please", ["BOOK"], "word")).toBeNull();
    expect(matchedKeyword("nice bookshelf", ["BOOK"], "word")).toBeNull();
  });
  it("handles other languages and phrases", () => {
    expect(matchedKeyword("Magkano po?", ["magkano"], "word")).toBe("magkano");
    expect(matchedKeyword("how much is it", ["how much"], "word")).toBe("how much");
  });
  it("contains and exact", () => {
    expect(matchedKeyword("booking", ["book"], "contains")).toBe("book");
    expect(matchedKeyword(" Menu ", ["MENU"], "exact")).toBe("MENU");
    expect(matchedKeyword("menu pls", ["MENU"], "exact")).toBeNull();
  });
  it("no keywords: every comment", () => {
    expect(matchedKeyword("hi", [], "word")).toBe("");
  });
});
