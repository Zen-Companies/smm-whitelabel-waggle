import { describe, expect, it } from "vitest";
import { normalWord, wordsOverlap, wordTakenBy, wordTakenLine } from "./word-clash";

const a = (over: Partial<Parameters<typeof wordTakenBy>[1][number]> = {}) => ({
  id: "a1",
  name: "Booking link on BOOK",
  accountId: "acc_ig",
  trigger: "comment" as const,
  platformPostId: null,
  keywords: ["BOOK"],
  isActive: true,
  ...over,
});

describe("decision 7: the same word in two automations", () => {
  it("two all-posts automations on one account can't share a word (any case, #)", () => {
    expect(wordTakenBy({ words: ["#book"], accountId: "acc_ig" }, [a()])).toEqual({
      word: "BOOK",
      name: "Booking link on BOOK",
    });
    expect(normalWord(" #Book ")).toBe("book");
  });
  it("another account, another word, or itself: free", () => {
    expect(wordTakenBy({ words: ["BOOK"], accountId: "acc_fb" }, [a()])).toBeNull();
    expect(wordTakenBy({ words: ["MENU"], accountId: "acc_ig" }, [a()])).toBeNull();
    expect(
      wordTakenBy({ words: ["BOOK"], accountId: "acc_ig", selfIds: ["a1"] }, [a()]),
    ).toBeNull();
  });
  it("a one-post automation never clashes (it wins on its own post)", () => {
    expect(
      wordTakenBy({ words: ["BOOK"], accountId: "acc_ig", platformPostId: "post_1" }, [a()]),
    ).toBeNull();
    expect(
      wordTakenBy({ words: ["BOOK"], accountId: "acc_ig" }, [a({ platformPostId: "post_1" })]),
    ).toBeNull();
  });
  it("one switched off by the owner is free; one Waggle paused for a while isn't", () => {
    const off = a({ isActive: false });
    expect(wordTakenBy({ words: ["BOOK"], accountId: "acc_ig" }, [off])).toBeNull();
    expect(
      wordTakenBy({ words: ["BOOK"], accountId: "acc_ig" }, [off], new Set(["a1"])),
    ).not.toBeNull();
  });
  it("story mentions and other triggers aren't word automations", () => {
    expect(
      wordTakenBy({ words: ["BOOK"], accountId: "acc_ig", trigger: "story_mention" }, [a()]),
    ).toBeNull();
    expect(
      wordTakenBy({ words: ["BOOK"], accountId: "acc_ig" }, [a({ trigger: "story_reply" })]),
    ).toBeNull();
  });
  it("says which one has it", () => {
    expect(wordTakenLine({ word: "BOOK", name: "Booking link on BOOK" })).toBe(
      "The word BOOK is taken, by “Booking link on BOOK”. Pick another word.",
    );
  });
});

describe("wordsOverlap (staging QA, 10 Dec)", () => {
  it("a word inside a longer one, as whole words, clashes", () => {
    expect(wordsOverlap("BOOK", "BOOK NOW")).toBe(true);
    expect(wordsOverlap("book now", "#Book")).toBe(true);
    expect(wordsOverlap("BOOK", "BOOKING")).toBe(false);
    expect(wordsOverlap("MENU", "BOOK NOW")).toBe(false);
  });
});
