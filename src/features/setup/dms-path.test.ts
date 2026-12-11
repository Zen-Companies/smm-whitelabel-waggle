import { describe, expect, it } from "vitest";
import {
  answeredLine,
  answerNowLabel,
  areInLine,
  danceLines,
  defaultTicked,
  dmsPlanBack,
  dmsPlanBackParam,
  readyOf,
  closesIn,
  doneCopy,
  factAsk,
  kindAgo,
  limitLine,
  metaRule,
  missedNumbers,
  nextPlatform,
  onFreeChip,
  planTitle,
  postsLine,
  priceAsks,
  priceTip,
  roomLine,
  sendLabel,
  teachLine,
} from "./dms-path";

describe("screen 5", () => {
  it("names Meta's rule only on Facebook and Instagram", () => {
    expect(metaRule("facebook")).toBe(true);
    expect(metaRule("instagram")).toBe(true);
    expect(metaRule("tiktok")).toBe(false);
  });
  it("adds DMs still in the window and comments, never the locked ones", () => {
    expect(missedNumbers({ locked: 14, dms: 6, comments: 9 })).toEqual({
      locked: 14,
      dms: 6,
      comments: 9,
      answerable: 15,
    });
    expect(missedNumbers({ locked: -1, dms: 0, comments: 0 }).answerable).toBe(0);
  });
  it("labels the button", () => {
    expect(answerNowLabel(15)).toBe("Answer these 15 now");
    expect(answerNowLabel(1)).toBe("Answer this one now");
  });
});

describe("screen 6", () => {
  it("send label follows the ticks", () => {
    expect(sendLabel(0)).toBe("Pick at least one");
    expect(sendLabel(1)).toBe("Send 1 reply");
    expect(sendLabel(3)).toBe("Send 3 replies");
  });
  it("ticks the items with a reply ready only", () => {
    expect(
      defaultTicked([
        { itemId: "a", hasDraft: true },
        { itemId: "b", hasDraft: false },
        { itemId: "c", hasDraft: true },
      ]),
    ).toEqual(["a", "c"]);
  });
  it("says the kind and how long ago", () => {
    const now = new Date("2026-12-05T12:00:00Z");
    expect(kindAgo("dm", "2026-12-05T09:00:00Z", now)).toBe("Message · 3 h ago");
    expect(kindAgo("comment", "2026-12-03T12:00:00Z", now)).toBe("Comment · 2 days ago");
    expect(kindAgo("dm", "2026-12-05T11:50:00Z", now)).toBe("Message · 10 min ago");
  });
});

describe("factAsk (Worker Bee's one fact)", () => {
  it("asks for the day's hours when a day is named", () => {
    const a = factAsk("Do you have anything open Saturday morning?");
    expect(a.field).toBe("hours");
    expect(a.ask).toBe("What are your Saturday hours?");
  });
  it("asks for opening hours otherwise", () => {
    expect(factAsk("What time do you close?").ask).toBe("What are your opening hours?");
  });
  it("asks the price, the address or the contact", () => {
    expect(factAsk("How much for a full color?").field).toBe("price");
    expect(factAsk("Where are you located?").field).toBe("address");
    expect(factAsk("What's your phone number").field).toBe("contact");
  });
  it("falls back to the owner's own answer, never a guess", () => {
    const a = factAsk("Can my dog come along?");
    expect(a.field).toBe("answer");
    expect(a.ask).toBe("What should Waggle tell them?");
  });
  it("never puts a made-up price in the example", () => {
    expect(factAsk("How much?").placeholder).not.toMatch(/\d/);
  });
});

describe("screen 7", () => {
  it("counts what was sent and what's left", () => {
    expect(doneCopy(2, 13)).toEqual({
      title: "2 replies sent",
      more: "13 more are still waiting.",
    });
    expect(doneCopy(1, 0)).toEqual({ title: "1 reply sent", more: null });
    expect(doneCopy(3, 1).more).toBe("1 more is still waiting.");
    expect(answeredLine(2)).toBe("2 missed messages answered");
    expect(answeredLine(1)).toBe("1 missed message answered");
  });
  it("says the posts line from the read", () => {
    expect(postsLine(2)).toBe("Only 2 posts in 30 days");
    expect(postsLine(1)).toBe("Only 1 post in 30 days");
    expect(postsLine(12)).toBe("12 posts in 30 days");
    expect(postsLine(null)).toBeNull();
  });
  it("says what the waiting messages ask about", () => {
    expect(teachLine(["How much for a cut?", "What's the price?", "Open Saturday?"])).toBe(
      "2 people asked about price · 1 about hours",
    );
    expect(teachLine(["Open Sunday?"])).toBe("1 person asked about hours");
    expect(teachLine(["Love it!"])).toBeNull();
  });
  it("suggests the platform that pairs with the first", () => {
    expect(nextPlatform("facebook", ["tiktok", "instagram"])).toBe("instagram");
    expect(nextPlatform("instagram", ["tiktok", "facebook"])).toBe("facebook");
    expect(nextPlatform("tiktok", ["linkedin"])).toBe("linkedin");
    expect(nextPlatform("facebook", [])).toBeNull();
  });
});

describe("screens 8 to 11", () => {
  it("words the plan page for adding accounts", () => {
    expect(onFreeChip(1)).toBe("Right now you're on Free · 1 account");
    expect(planTitle("Instagram")).toBe("Add Instagram and more");
    expect(planTitle(null)).toBe("Add more accounts");
  });
  it("says the room left", () => {
    expect(roomLine("Solo", 2)).toBe("Solo has room for 2 more.");
    expect(roomLine("Solo", 0)).toMatch(/^Solo is full/);
  });
  it("runs the loader's three lines", () => {
    expect(danceLines("Instagram")).toEqual([
      "Connecting Instagram",
      "Reading its last 30 days",
      "Getting Today ready",
    ]);
  });
  it("says which platforms are in", () => {
    expect(areInLine(["Facebook", "Instagram"])).toBe(
      "Facebook and Instagram are in. Here's what needs you.",
    );
    expect(areInLine(["TikTok"])).toBe("TikTok is in. Here's what needs you.");
    expect(areInLine([])).toBeNull();
  });
  it("shows the price tip only when people asked and prices aren't known", () => {
    expect(priceAsks(["How much?", "hi", "price list?"])).toBe(2);
    expect(priceTip(3, false)).toMatch(/^3 people asked about price this month\./);
    expect(priceTip(3, true)).toBeNull();
    expect(priceTip(0, false)).toBeNull();
  });
});

describe("limitLine", () => {
  const replies = { used: 100, allowance: 100, resets: "January 1" };
  it("says the reply limit first, then the AI budget, then the warning", () => {
    expect(limitLine({ replies: { ...replies, level: "reached" }, aiCapReached: true })).toBe(
      "Waggle has written all 100 replies for this month. New ones wait until January 1. Replies already written can still be sent.",
    );
    expect(limitLine({ replies: null, aiCapReached: true })).toMatch(/AI budget/);
    expect(
      limitLine({ replies: { ...replies, used: 85, level: "warn" }, aiCapReached: false }),
    ).toBe("You've used 85 of 100 replies this month.");
    expect(
      limitLine({ replies: { ...replies, used: 3, level: "ok" }, aiCapReached: false }),
    ).toBeNull();
  });
});

describe("doneCopy with nothing sent", () => {
  it("never says 0 replies sent", () => {
    expect(doneCopy(0, 3).title).toBe("Nothing sent yet");
  });
});

describe("closesIn", () => {
  const now = new Date("2026-12-07T10:00:00Z");
  it("says hours or minutes while the window is open", () => {
    expect(closesIn("2026-12-07T13:20:00Z", now)).toBe("closes in 3 h");
    expect(closesIn("2026-12-07T10:40:00Z", now)).toBe("closes in 40 min");
    expect(closesIn("2026-12-07T10:00:30Z", now)).toBe(null);
  });
  it("says nothing when closed, unknown or a day or more away", () => {
    expect(closesIn("2026-12-07T09:00:00Z", now)).toBeNull();
    expect(closesIn(null, now)).toBeNull();
    expect(closesIn("2026-12-08T10:00:00Z", now)).toBeNull();
  });
});

describe("readyOf", () => {
  it("counts written or sent out of what was waiting, only with more than one", () => {
    expect(readyOf(1, 3)).toBe("1 of 3 ready");
    expect(readyOf(0, 5)).toBe("0 of 5 ready");
    expect(readyOf(4, 3)).toBe("3 of 3 ready");
    expect(readyOf(0, 1)).toBeNull();
  });
});

describe("dmsPlanBack (onboarding P9, the Back rule)", () => {
  it("goes back to What you missed when it came from its Skip", () => {
    expect(dmsPlanBack("setup")).toBe("/setup");
    expect(dmsPlanBackParam("setup")).toBe("&back=setup");
  });
  it("otherwise to the answer screen, replies shown as sent (exception 3)", () => {
    expect(dmsPlanBack(null)).toBe("/setup/answer");
    expect(dmsPlanBack("https://evil.example")).toBe("/setup/answer");
    expect(dmsPlanBackParam(undefined)).toBe("");
  });
});
