import { describe, expect, it } from "vitest";
import { readAsks, type ReadMessage } from "./on-its-own";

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
      readAsks([
        m({ text: "menu please", sender: "a" }),
        m({ text: "can I see the menu?", sender: "a" }),
        m({ text: "Menu?", sender: "b", kind: "dm", postId: null }),
        m({ text: "menu", sender: "c", category: "spam" }),
      ]).menuAsks,
    ).toBe(2);
  });

  it("counts price askers in comments and the posts they asked on", () => {
    expect(
      readAsks([
        m({ text: "how much?", sender: "a", postId: "p1" }),
        m({ text: "magkano po", sender: "b", postId: "p2" }),
        m({ text: "price?", sender: "c", postId: "p2" }),
        m({ text: "how much?", sender: "d", kind: "dm", postId: null }),
        m({ text: "open sunday?", sender: "e" }),
      ]),
    ).toEqual({ menuAsks: 0, priceAsks: 3, pricePosts: 2 });
  });
});
