import { describe, expect, it } from "vitest";
import {
  askedAgo,
  asksBusinessName,
  bubbleWords,
  combsFilled,
  draftedLine,
  firstNameOnly,
  messagesSoFar,
  minutesSaved,
  moreDmsLine,
  pickFirstReply,
  type FirstReplyCandidate,
} from "./card-first";

const now = new Date("2026-11-30T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();

function reply(over: Partial<FirstReplyCandidate> & { itemId: string }): FirstReplyCandidate {
  return {
    draftId: `d-${over.itemId}`,
    kind: "dm",
    author: "Maya Cruz",
    receivedAt: ago(2),
    hoursLeft: 22,
    approved: false,
    ...over,
  };
}

describe("honeycomb progress after the card", () => {
  it("fills one cell per step, the card first", () => {
    expect(combsFilled("started")).toBe(1);
    expect(combsFilled("connect")).toBe(1);
    expect(combsFilled("reading")).toBe(2);
    expect(combsFilled("first")).toBe(3);
    expect(combsFilled("answers")).toBe(4);
    expect(combsFilled("done")).toBe(5);
  });
});

describe("which first real reply to show", () => {
  it("the most recent DM still inside its reply window", () => {
    const pick = pickFirstReply([
      reply({ itemId: "old", receivedAt: ago(20), hoursLeft: 4 }),
      reply({ itemId: "new", receivedAt: ago(1), hoursLeft: 23 }),
      reply({ itemId: "mid", receivedAt: ago(8), hoursLeft: 16 }),
    ]);
    expect(pick?.reply.itemId).toBe("new");
    expect(pick?.moreDms).toBe(2);
  });

  it("never a DM whose window closed, nor one already sent", () => {
    const pick = pickFirstReply([
      reply({ itemId: "closed", receivedAt: ago(1), hoursLeft: null }),
      reply({ itemId: "sent", receivedAt: ago(1), approved: true }),
      reply({ itemId: "open", receivedAt: ago(5), hoursLeft: 19 }),
    ]);
    expect(pick?.reply.itemId).toBe("open");
    expect(pick?.moreDms).toBe(0);
  });

  it("falls back to the most recent comment", () => {
    const pick = pickFirstReply([
      reply({ itemId: "c1", kind: "comment", hoursLeft: null, receivedAt: ago(30) }),
      reply({ itemId: "c2", kind: "comment", hoursLeft: null, receivedAt: ago(3) }),
      reply({ itemId: "closed", hoursLeft: null }),
    ]);
    expect(pick?.reply.itemId).toBe("c2");
    expect(pick?.moreDms).toBe(0);
  });

  it("no answerable message: the screen is skipped", () => {
    expect(pickFirstReply([])).toBeNull();
    expect(pickFirstReply([reply({ itemId: "closed", hoursLeft: null })])).toBeNull();
    expect(pickFirstReply([reply({ itemId: "r", kind: "review", hoursLeft: null })])).toBeNull();
  });

  it("the customer's first name only", () => {
    expect(firstNameOnly("Maya Cruz")).toBe("Maya");
    expect(firstNameOnly("@maya_bakes")).toBe("Maya");
    expect(firstNameOnly("@JOHN.doe")).toBe("John");
    expect(firstNameOnly("@x")).toBe("A customer");
    expect(firstNameOnly("@12345")).toBe("A customer");
    expect(firstNameOnly(null)).toBe("A customer");
  });

  it("when they asked", () => {
    expect(askedAgo(ago(0.2), now)).toBe("just now");
    expect(askedAgo(ago(1), now)).toBe("an hour ago");
    expect(askedAgo(ago(5), now)).toBe("5 hours ago");
    expect(askedAgo(ago(30), now)).toBe("yesterday");
    expect(askedAgo(ago(75), now)).toBe("3 days ago");
  });

  it("+ N more missed DMs", () => {
    expect(moreDmsLine(6)).toBe("+ 6 more missed DMs");
    expect(moreDmsLine(1)).toBe("+ 1 more missed DM");
    expect(moreDmsLine(0)).toBeNull();
  });
});

describe("time saved: about 3.5 minutes per drafted reply", () => {
  it("rounds small numbers to the minute and larger ones to 5", () => {
    expect(minutesSaved(0)).toBe(0);
    expect(minutesSaved(1)).toBe(4);
    expect(minutesSaved(2)).toBe(7);
    expect(minutesSaved(12)).toBe(40);
    expect(minutesSaved(20)).toBe(70);
  });

  it("says it as the board does", () => {
    expect(draftedLine(12)).toBe("Waggle has drafted 12 replies · ~40 min saved");
    expect(draftedLine(1)).toBe("Waggle has drafted 1 reply · ~4 min saved");
    expect(draftedLine(40)).toBe("Waggle has drafted 40 replies · ~2.5 h saved");
    expect(draftedLine(0)).toBeNull();
  });
});

describe("the business-name form on /welcome", () => {
  const base = { hasBrand: false, personal: true, cardFirst: true, connectLater: false };

  it("card-first sign-ups skip it: the name comes from the connected account", () => {
    expect(asksBusinessName(base)).toBe(false);
  });

  it("still asked after Connect later", () => {
    expect(asksBusinessName({ ...base, connectLater: true })).toBe(true);
  });

  it("Free mode is unchanged: connect first, step 3 asks the name when needed", () => {
    expect(asksBusinessName({ ...base, cardFirst: false })).toBe(false);
    expect(asksBusinessName({ ...base, cardFirst: false, connectLater: true })).toBe(false);
  });

  it("a team organization's first brand is named as before; a business that has one isn't", () => {
    expect(asksBusinessName({ ...base, personal: false })).toBe(true);
    expect(asksBusinessName({ ...base, hasBrand: true, connectLater: true })).toBe(false);
  });
});

describe("while Waggle reads", () => {
  it("bubbles are topics only, never names or words", () => {
    expect(
      bubbleWords([
        { label: "Prices", count: 5, muted: false },
        { label: "Not about your business", count: 9, muted: true },
        { label: "Opening hours", count: 2, muted: false },
        { label: "Delivery", count: 0, muted: false },
        { label: "Where you are", count: 1, muted: false },
        { label: "Questions", count: 1, muted: false },
      ]),
    ).toEqual(["prices?", "opening hours?", "where you are?"]);
  });

  it("N messages so far", () => {
    expect(messagesSoFar({ messagesFound: 20, commentsFound: 3 })).toBe("23 messages so far");
    expect(messagesSoFar({ messagesFound: 1, commentsFound: 0 })).toBe("1 message so far");
  });
});
