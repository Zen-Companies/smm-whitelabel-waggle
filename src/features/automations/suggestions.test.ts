import { describe, expect, it } from "vitest";
import {
  oneAnswerWhere,
  asksFor,
  asksForMenu,
  oneAnswerKind,
  ownerAnswerFrom,
  SUGGESTION_WORD,
  menuAnswerFrom,
  suggestAutomations,
  suggestionAutomation,
  suggestionMessage,
  type ReadSignals,
} from "./suggestions";

const busyCafe: ReadSignals = {
  platform: "instagram",
  businessType: "food",
  messages: 41,
  asks: 4,
  priceAsks: 6,
  pricePosts: 3,
  storyMentions: null,
  answer: { link: "harbourbean.ph/menu", answer: null },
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
    expect(
      suggestAutomations({ ...busyCafe, answer: null })!.suggestions.map((s) => s.kind),
    ).toEqual(["story_thanks"]);
    expect(suggestAutomations({ ...busyCafe, asks: 0 })!.suggestions.map((s) => s.kind)).toEqual([
      "story_thanks",
    ]);
    expect(
      suggestAutomations({
        ...busyCafe,
        answer: { link: null, answer: "Coffee, cakes, sandwiches." },
      })!.suggestions[0].message,
    ).toBe("Here's our menu, {first name}: Coffee, cakes, sandwiches.");
  });

  it("a quiet account gets Comment WIN to enter, off to start", () => {
    const quiet = suggestAutomations({
      ...busyCafe,
      messages: 3,
      asks: 0,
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
    const one = suggestAutomations({ ...busyCafe, priceAsks: 1, pricePosts: 1, asks: 1 })!;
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
    ).toMatchObject({ link: "https://harbourbean.ph/menu", answer: null });
    expect(
      menuAnswerFrom([{ title: "What we serve", content: "See our menu at harbourbean.ph/menu" }]),
    ).toMatchObject({ link: "harbourbean.ph/menu", answer: null });
    expect(menuAnswerFrom([{ title: "Menu", content: "Coffee and cakes." }])).toMatchObject({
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

describe("round 3: the one-answer row follows the business type (approved 9 Dec)", () => {
  const plumber: ReadSignals = {
    platform: "facebook",
    businessType: "services",
    messages: 30,
    asks: 5,
    priceAsks: 4,
    pricePosts: 2,
    storyMentions: null,
    answer: { link: "rivera-plumbing.ph/book", answer: null },
    businessName: "Rivera Plumbing",
  };

  it("T1, a plumber: QUOTE with the board's message, and the prices ✓ line", () => {
    expect(suggestAutomations(plumber)).toEqual({
      suggestions: [
        {
          kind: "quote",
          why: "5 people asked for a quote",
          title: "Reply to anyone who comments QUOTE",
          message:
            "Thanks {first name}! Tell us what you need and your area, or book a call here: rivera-plumbing.ph/book",
          where: "One answer for everyone · on all your posts",
          on: true,
        },
      ],
      price: { why: "4 people asked about prices, on 2 different posts" },
    });
    // On Instagram too: trades don't get story thanks (decision 2).
    expect(
      suggestAutomations({ ...plumber, platform: "instagram" })!.suggestions.map((s) => s.kind),
    ).toEqual(["quote"]);
  });

  it("T2, a vague category: the INFO fallback, only with a website link", () => {
    const studio: ReadSignals = {
      ...plumber,
      platform: "instagram",
      businessType: null,
      asks: 3,
      priceAsks: 0,
      pricePosts: 0,
      answer: { link: "northpixel.studio", answer: null },
    };
    expect(suggestAutomations(studio)!.suggestions).toEqual([
      {
        kind: "info",
        why: "3 people asked for more info",
        title: "Send your website to anyone who comments INFO",
        message: "Here you go, {first name}: northpixel.studio",
        where: "One answer for everyone · on all your posts",
        on: true,
      },
    ]);
    expect(suggestAutomations({ ...studio, answer: null })).toBeNull();
    expect(oneAnswerKind("something-new")).toBe("info");
    expect(oneAnswerKind(undefined)).toBe("info");
  });

  it("a salon: BOOK and story thanks on Instagram", () => {
    const salon = suggestAutomations({
      ...plumber,
      platform: "instagram",
      businessType: "beauty",
      asks: 1,
      priceAsks: 0,
      answer: { link: "https://glow.ph/book", answer: null },
      businessName: "Glow Salon",
    })!;
    expect(salon.suggestions.map((s) => [s.kind, s.why, s.title])).toEqual([
      ["book", "1 person asked to book", "Send your booking link to anyone who comments BOOK"],
      ["story_thanks", null, "Thank people who mention you in a story"],
    ]);
    expect(salon.suggestions[0].message).toBe(
      "Here's where to book, {first name}: https://glow.ph/book",
    );
  });

  it("every type's word, title and why line", () => {
    const row = (businessType: string) =>
      suggestAutomations({
        ...plumber,
        businessType,
        asks: 2,
        priceAsks: 0,
        answer: { link: "x.ph/a", answer: null },
      })!.suggestions[0];
    expect(row("health").title).toBe("Send your booking link to anyone who comments BOOK");
    expect(row("fitness").why).toBe("2 people asked to book");
    expect([row("shop").title, row("shop").why]).toEqual([
      "Send your shop link to anyone who comments SHOP",
      "2 people asked where to buy",
    ]);
    expect([row("realestate").title, row("realestate").why]).toEqual([
      "Send your listings to anyone who comments VIEW",
      "2 people asked about listings",
    ]);
    expect(row("food").why).toBe("2 people asked for your menu");
  });

  it("no link: no row (only the menu may be a short answer); nobody asked: no row", () => {
    const noLink = { ...plumber, answer: { link: null, answer: "Call us on 0917 000 0000" } };
    expect(suggestAutomations(noLink)!.suggestions).toEqual([]);
    expect(suggestAutomations({ ...plumber, answer: null })!.suggestions).toEqual([]);
    expect(suggestAutomations({ ...plumber, asks: 0, priceAsks: 0 })).toBeNull();
  });

  it("story thanks only for food, beauty, fitness and shop", () => {
    const story = (businessType: string | null) =>
      suggestAutomations({ ...busyCafe, businessType, asks: 0 })?.suggestions.some(
        (s) => s.kind === "story_thanks",
      ) ?? false;
    expect(["food", "beauty", "fitness", "shop"].map(story)).toEqual([true, true, true, true]);
    expect(["services", "realestate", "health", "other", null].map(story)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it("asks per type; 'price list' is a menu ask only for food", () => {
    expect(asksFor("menu", "Do you have a price list?")).toBe(true);
    expect(asksFor("quote", "Do you have a price list?")).toBe(false);
    expect(asksFor("quote", "Can I get a quote for a leaking pipe?")).toBe(true);
    expect(asksFor("quote", "do you cover Makati?")).toBe(true);
    expect(asksFor("book", "Any slots on Saturday?")).toBe(true);
    expect(asksFor("book", "Love this colour")).toBe(false);
    expect(asksFor("shop", "where to buy this?")).toBe(true);
    expect(asksFor("view", "Is the unit still available?")).toBe(true);
    expect(asksFor("info", "more details pls")).toBe(true);
    expect(asksFor("info", "nice work!")).toBe(false);
  });

  it("finds the owner's link by the type's topic, titles first, nothing invented", () => {
    const kb = [
      { title: "Hours", content: "8 to 5, see https://rivera.ph/hours" },
      { title: "Booking", content: "Book a call at rivera-plumbing.ph/book." },
      { title: "Website", content: "northpixel.studio" },
      { title: "Contact", content: "Email hi@northpixel.studio" },
    ];
    expect(ownerAnswerFrom("quote", kb)).toMatchObject({
      link: "rivera-plumbing.ph/book",
      answer: null,
    });
    expect(ownerAnswerFrom("book", kb)).toMatchObject({
      link: "rivera-plumbing.ph/book",
      answer: null,
    });
    expect(ownerAnswerFrom("info", kb)).toMatchObject({ link: "northpixel.studio", answer: null });
    expect(ownerAnswerFrom("info", [kb[3]])).toBeNull();
    expect(ownerAnswerFrom("shop", kb)).toBeNull();
    expect(ownerAnswerFrom("view", [{ title: "Listings", content: "All our units." }])).toBeNull();
    expect(
      ownerAnswerFrom("view", [{ title: "Listings", content: "https://homes.ph/listings" }]),
    ).toMatchObject({ link: "https://homes.ph/listings", answer: null });
  });

  it("the Zernio automation uses the type's word", () => {
    expect(SUGGESTION_WORD).toMatchObject({ quote: "QUOTE", book: "BOOK", info: "INFO" });
    expect(
      suggestionAutomation({ kind: "quote", message: "Thanks {first name}! x.ph/book" }, "acc"),
    ).toEqual({
      name: "Reply to quotes: comment QUOTE",
      accountId: "acc",
      keywords: ["QUOTE"],
      matchMode: "word",
      dmMessage: "Thanks {{first_name}}! x.ph/book",
      once: true,
    });
    expect(suggestionAutomation({ kind: "info", message: "Here" }, "acc")?.keywords).toEqual([
      "INFO",
    ]);
  });
});

describe("oneAnswerWhere (board round 3: which answer it came from)", () => {
  it("names the Business info answer, else says it's one answer for everyone", () => {
    expect(oneAnswerWhere("Booking")).toBe('From your answer "Booking" · on all your posts');
    expect(oneAnswerWhere(undefined)).toBe("One answer for everyone · on all your posts");
    expect(oneAnswerWhere("  ")).toBe("One answer for everyone · on all your posts");
  });
});
