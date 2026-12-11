import { describe, expect, it } from "vitest";
import type { AutomationSuggestion } from "@/features/automations/suggestions";
import { hasSuggestions, readAsks, readSorted, type ReadMessage } from "./on-its-own";

const m = (over: Partial<ReadMessage>): ReadMessage => ({
  text: "",
  kind: "comment",
  category: "faq",
  postId: "p1",
  sender: "a",
  ...over,
});

describe("readAsks (Automations round 2)", () => {
  it("counts menu askers once each, on comments and DMs", () => {
    expect(
      readAsks(
        [
          m({ text: "menu please", sender: "a" }),
          m({ text: "can I see the menu?", sender: "a" }),
          m({ text: "Menu?", sender: "b", kind: "dm", postId: null }),
          m({ text: "menu", sender: "c", category: "spam" }),
        ],
        "menu",
      ).asks,
    ).toBe(2);
  });

  it("counts price askers in comments and the posts they asked on", () => {
    expect(
      readAsks(
        [
          m({ text: "how much?", sender: "a", postId: "p1" }),
          m({ text: "magkano po", sender: "b", postId: "p2" }),
          m({ text: "price?", sender: "c", postId: "p2" }),
          m({ text: "how much?", sender: "d", kind: "dm", postId: null }),
          m({ text: "open sunday?", sender: "e" }),
        ],
        "menu",
      ),
    ).toEqual({ asks: 0, priceAsks: 3, pricePosts: 2 });
  });
});

describe("readAsks per business type (round 3)", () => {
  it("a plumber: quote askers, and 'price list' only counts toward prices", () => {
    expect(
      readAsks(
        [
          m({ text: "Can I get a quote?", sender: "a", postId: "p1" }),
          m({ text: "estimate for a leak pls", sender: "b", kind: "dm", postId: null }),
          m({ text: "do you have a price list?", sender: "c", postId: "p2" }),
        ],
        "quote",
      ),
    ).toEqual({ asks: 2, priceAsks: 1, pricePosts: 1 });
  });

  it("a salon: booking askers", () => {
    expect(
      readAsks(
        [
          m({ text: "any slots Saturday?", sender: "a" }),
          m({ text: "how do I book?", sender: "b" }),
          m({ text: "menu?", sender: "c" }),
        ],
        "book",
      ).asks,
    ).toBe(2);
  });
});

describe("readSorted (P2: loads once the read is sorted)", () => {
  it("not while reading or sorting", () => {
    expect(readSorted("reading")).toBe(false);
    expect(readSorted("sorting")).toBe(false);
  });
  it("while writing replies and once ready (a read can go back from ready to drafting)", () => {
    expect(readSorted("drafting")).toBe(true);
    expect(readSorted("ready")).toBe(true);
  });
});

describe("hasSuggestions (PB: skipped with nothing to switch on)", () => {
  const s: AutomationSuggestion = {
    kind: "story_thanks",
    title: "Send the menu",
    why: null,
    message: "Here it is",
    where: "Comments",
    on: true,
  };
  it("none: skipped", () => {
    expect(hasSuggestions(null)).toBe(false);
    expect(hasSuggestions({ suggestions: [], price: null })).toBe(false);
  });
  it("the prices line alone: skipped", () => {
    expect(hasSuggestions({ suggestions: [], price: { why: "3 people asked about prices" } })).toBe(
      false,
    );
  });
  it("one or more to switch on: shown", () => {
    expect(hasSuggestions({ suggestions: [s], price: null })).toBe(true);
  });
});
