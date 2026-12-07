import { describe, expect, it } from "vitest";
import {
  choiceCopy,
  dmsLanding,
  isStartPath,
  nothingCopy,
  SCAN_LINES,
  scanLine,
  suggestedStart,
  WAITING_LINE,
} from "./start-path";

describe("suggestedStart", () => {
  it("suggests the DMs at 5 or more waiting", () => {
    expect(WAITING_LINE).toBe(5);
    expect(suggestedStart({ waiting: 5, commentsOnly: false })).toBe("dms");
    expect(suggestedStart({ waiting: 40, commentsOnly: false })).toBe("dms");
  });
  it("suggests engagement under 5 waiting", () => {
    expect(suggestedStart({ waiting: 4, commentsOnly: false })).toBe("engagement");
    expect(suggestedStart({ waiting: 0, commentsOnly: false })).toBe("engagement");
  });
  it("suggests engagement when only comments were read", () => {
    expect(suggestedStart({ waiting: 12, commentsOnly: true })).toBe("engagement");
  });
});

describe("dmsLanding", () => {
  it("opens What you missed at 5 or more waiting, else 5a", () => {
    expect(dmsLanding(5)).toBe("missed");
    expect(dmsLanding(4)).toBe("nothing");
    expect(dmsLanding(0)).toBe("nothing");
  });
});

describe("isStartPath", () => {
  it("knows the two picks only", () => {
    expect(isStartPath("dms")).toBe(true);
    expect(isStartPath("engagement")).toBe(true);
    expect(isStartPath("busy")).toBe(false);
    expect(isStartPath(null)).toBe(false);
  });
});

describe("choiceCopy", () => {
  const base = { platform: "Facebook", postsFound: 2, messages: 3, commentsOnly: false };
  it("busy: DMs on top with the waiting count", () => {
    const c = choiceCopy({ ...base, waiting: 15 });
    expect(c.order).toEqual(["dms", "engagement"]);
    expect(c.sub).toBe("Your last 30 days on Facebook. What do you want to fix first?");
    expect(c.dms.stat).toBe("15 messages still waiting for a reply");
    expect(c.dms.tone).toBe("plain");
    expect(c.engagement.stat).toBe("Only 2 posts in 30 days");
    expect(c.engagement.tone).toBe("danger");
    expect(c.engagement.body).toMatch(/^Write one post/);
  });
  it("quiet: engagement on top, the DMs line says what's true", () => {
    const c = choiceCopy({ ...base, waiting: 1 });
    expect(c.order).toEqual(["engagement", "dms"]);
    expect(c.sub).toBe(
      "Your last 30 days on Facebook. Your page has gone quiet, so start with engagement.",
    );
    expect(c.dms.stat).toBe("1 waiting · 3 messages in 30 days");
    expect(c.dms.body).toMatch(/^Not much to catch up on yet/);
    expect(c.engagement.body).toMatch(/^Start here\./);
    expect(c.engagement.tone).toBe("honey");
  });
  it("nothing waiting: all answered, in green", () => {
    const c = choiceCopy({ ...base, waiting: 0 });
    expect(c.dms.stat).toBe("0 waiting · all 3 messages answered");
    expect(c.dms.tone).toBe("success");
    expect(c.dms.body).toMatch(/^Nothing to catch up on yet/);
  });
  it("no messages at all, and one message", () => {
    expect(choiceCopy({ ...base, waiting: 0, messages: 0 }).dms.stat).toBe(
      "No messages in 30 days",
    );
    expect(choiceCopy({ ...base, waiting: 1, messages: 1 }).dms.stat).toBe(
      "1 waiting · 1 message in 30 days",
    );
  });
  it("posts: none, one, many, unknown", () => {
    expect(choiceCopy({ ...base, waiting: 0, postsFound: 0 }).engagement.stat).toBe(
      "No posts in 30 days",
    );
    expect(choiceCopy({ ...base, waiting: 0, postsFound: 1 }).engagement.stat).toBe(
      "Only 1 post in 30 days",
    );
    expect(choiceCopy({ ...base, waiting: 0, postsFound: 12 }).engagement.stat).toBe(
      "12 posts in 30 days",
    );
    expect(choiceCopy({ ...base, waiting: 0, postsFound: null }).engagement.stat).toBe(
      "More posts, more people finding you",
    );
  });
  it("comments only: says so, engagement on top", () => {
    const c = choiceCopy({ ...base, waiting: 9, commentsOnly: true });
    expect(c.order[0]).toBe("engagement");
    expect(c.sub).toBe("Your last 30 days on Facebook. Waggle read your comments only.");
    expect(c.dms.stat).toBe("9 comments waiting for a reply");
  });
});

describe("nothingCopy (5a)", () => {
  it("all answered", () => {
    expect(nothingCopy({ messages: 3, waiting: 0, postsFound: 2 })).toEqual({
      big: "3",
      stat: "messages in 30 days, all answered",
      note: "Nice. Nothing slipped through.",
      tone: "success",
      why: "You posted 2 times in 30 days. When a page posts less, fewer people see it, so fewer people message.",
    });
  });
  it("a few waiting, one message, no posts, posts unknown", () => {
    expect(nothingCopy({ messages: 1, waiting: 1, postsFound: 0 })).toMatchObject({
      big: "1",
      stat: "message in 30 days, 1 still waiting",
      note: "Answer it from your home.",
      tone: "plain",
      why: "You didn’t post in the last 30 days. When a page posts less, fewer people see it, so fewer people message.",
    });
    expect(nothingCopy({ messages: 0, waiting: 0, postsFound: null })).toMatchObject({
      big: "0",
      stat: "messages in 30 days",
      why: "When a page posts less, fewer people see it, so fewer people message.",
    });
  });
});

describe("scanLine", () => {
  it("rotates the three lines and loops", () => {
    expect(SCAN_LINES).toEqual([
      "Reading your messages",
      "Reading your comments",
      "Reading your own posts",
    ]);
    expect(scanLine(0)).toBe("Reading your messages");
    expect(scanLine(2)).toBe("Reading your own posts");
    expect(scanLine(3)).toBe("Reading your messages");
  });
});
