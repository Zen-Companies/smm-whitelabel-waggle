import { describe, expect, it } from "vitest";
import {
  asksForMenu,
  menuAnswerFrom,
  suggestAutomations,
  suggestionAutomation,
  suggestionMessage,
  type ReadSignals,
} from "./suggestions";

const busyCafe: ReadSignals = {
  platform: "instagram",
  messages: 41,
  menuAsks: 4,
  priceAsks: 6,
  pricePosts: 3,
  storyMentions: null,
  menu: { link: "harbourbean.ph/menu", answer: null },
  businessName: "Harbour Bean",
};

describe("suggestAutomations (Automations round 2, approved 9 Dec)", () => {
  it("the board's café: the menu, story thanks, and the prices ✓ line", () => {
    const screen = suggestAutomations(busyCafe)!;
    expect(screen.suggestions).toEqual([
      {
        kind: "menu",
        why: "4 people asked for your menu",
        title: "Send the menu to anyone who comments MENU",
        message: "Here's our menu, {first name}: harbourbean.ph/menu",
        where: "One answer for everyone · on all your posts",
        on: true,
      },
      {
        kind: "story_thanks",
        why: null,
        title: "Thank people who mention you in a story",
        message: "Thank you for the shout-out, {first name}! 💛 See you at Harbour Bean.",
        where: "Instagram",
        on: true,
      },
    ]);
    expect(screen.price).toEqual({ why: "6 people asked about prices, on 3 different posts" });
  });

  it("story mentions: counted when the read knows, never when it saw none, Instagram only", () => {
    const counted = suggestAutomations({ ...busyCafe, storyMentions: 3 })!;
    expect(counted.suggestions[1].why).toBe("3 people tagged you in their story");
    const none = suggestAutomations({ ...busyCafe, storyMentions: 0 })!;
    expect(none.suggestions.map((s) => s.kind)).toEqual(["menu"]);
    const facebook = suggestAutomations({ ...busyCafe, platform: "facebook" })!;
    expect(facebook.suggestions.map((s) => s.kind)).toEqual(["menu"]);
  });

  it("the menu needs both people asking and a menu answer in the business info", () => {
    expect(suggestAutomations({ ...busyCafe, menu: null })!.suggestions.map((s) => s.kind)).toEqual(
      ["story_thanks"],
    );
    expect(
      suggestAutomations({ ...busyCafe, menuAsks: 0 })!.suggestions.map((s) => s.kind),
    ).toEqual(["story_thanks"]);
    expect(
      suggestAutomations({
        ...busyCafe,
        menu: { link: null, answer: "Coffee, cakes, sandwiches." },
      })!.suggestions[0].message,
    ).toBe("Here's our menu, {first name}: Coffee, cakes, sandwiches.");
  });

  it("a quiet account gets Comment WIN to enter, off to start", () => {
    const quiet = suggestAutomations({
      ...busyCafe,
      messages: 3,
      menuAsks: 0,
      priceAsks: 0,
      pricePosts: 0,
    })!;
    expect(quiet.suggestions.map((s) => [s.kind, s.on])).toEqual([
      ["story_thanks", true],
      ["giveaway", false],
    ]);
    expect(quiet.suggestions[1]).toMatchObject({
      why: "Get comments going",
      title: "Comment WIN to enter",
      message: "You're in, {first name}! Winner picked Friday 🎉",
      where: "On your next post",
    });
    expect(quiet.price).toBeNull();
  });

  it("at most 3 rows: the prices line only when there's room; one post or one person reads right", () => {
    const full = suggestAutomations({ ...busyCafe, messages: 4 })!;
    expect(full.suggestions).toHaveLength(3);
    expect(full.price).toBeNull();
    const one = suggestAutomations({ ...busyCafe, priceAsks: 1, pricePosts: 1, menuAsks: 1 })!;
    expect(one.price).toEqual({ why: "1 person asked about prices" });
    expect(one.suggestions[0].why).toBe("1 person asked for your menu");
  });

  it("nothing fits: no screen", () => {
    expect(
      suggestAutomations({
        ...busyCafe,
        platform: "tiktok",
        priceAsks: 0,
      }),
    ).toBeNull();
    // TikTok can't DM: the prices line alone still shows.
    expect(suggestAutomations({ ...busyCafe, platform: "tiktok" })).toEqual({
      suggestions: [],
      price: { why: "6 people asked about prices, on 3 different posts" },
    });
  });

  it("story thanks without a business name", () => {
    expect(suggestionMessage("story_thanks", { businessName: null })).toBe(
      "Thank you for the shout-out, {first name}! 💛",
    );
  });
});

describe("asksForMenu and menuAnswerFrom", () => {
  it("finds menu asks", () => {
    expect(asksForMenu("Can I see your menu?")).toBe(true);
    expect(asksForMenu("menu po pls")).toBe(true);
    expect(asksForMenu("¿Tienen carta?")).toBe(true);
    expect(asksForMenu("Do you have a price list")).toBe(true);
    expect(asksForMenu("What time do you open?")).toBe(false);
    expect(asksForMenu("menudo recipe")).toBe(false);
  });

  it("takes the link from a menu answer, else a short one, never something unrelated", () => {
    expect(
      menuAnswerFrom([
        { title: "Opening hours", content: "7am to 9pm, see https://x.ph/hours" },
        { title: "Menu", content: "Our full menu: https://harbourbean.ph/menu." },
      ]),
    ).toEqual({ link: "https://harbourbean.ph/menu", answer: null });
    expect(
      menuAnswerFrom([{ title: "What we serve", content: "See our menu at harbourbean.ph/menu" }]),
    ).toEqual({ link: "harbourbean.ph/menu", answer: null });
    expect(menuAnswerFrom([{ title: "Menu", content: "Coffee and cakes." }])).toEqual({
      link: null,
      answer: "Coffee and cakes.",
    });
    expect(menuAnswerFrom([{ title: "Menu", content: "x".repeat(301) }])).toBeNull();
    expect(menuAnswerFrom([{ title: "Hours", content: "7 to 9" }])).toBeNull();
  });
});

describe("suggestionAutomation (what Zernio gets)", () => {
  it("menu: account-wide, the word MENU, the owner's message with Zernio's placeholder", () => {
    expect(
      suggestionAutomation({ kind: "menu", message: "Here's our menu, {first name}: x.ph" }, "acc"),
    ).toEqual({
      name: "Send the menu: comment MENU",
      accountId: "acc",
      keywords: ["MENU"],
      matchMode: "word",
      dmMessage: "Here's our menu, {{first_name}}: x.ph",
      once: true,
    });
  });

  it("story thanks: trigger story_mention, no keywords, no post", () => {
    const a = suggestionAutomation(
      { kind: "story_thanks", message: "Thanks {First Name}!" },
      "acc",
    );
    expect(a).toMatchObject({
      trigger: "story_mention",
      keywords: [],
      dmMessage: "Thanks {{first_name}}!",
    });
    expect(a).not.toHaveProperty("platformPostId");
  });

  it("the giveaway waits for the next post", () => {
    expect(suggestionAutomation({ kind: "giveaway", message: "You're in" }, "acc")).toBeNull();
  });
});
