import { describe, expect, it } from "vitest";
import {
  agoWords,
  dmRowLine,
  findings,
  freeMonthHero,
  othersWords,
  postedLast30,
  postedSavedLine,
  postTitleNow,
  startWithLabel,
  waitedTitle,
  waitingFinding,
  waitingCount,
  waitingTitle,
} from "./engagement-path";

const now = new Date("2026-12-05T12:00:00Z");

describe("waitingFinding", () => {
  it("is null when nothing waits", () => {
    expect(waitingFinding([], now)).toBeNull();
  });

  it("counts them and ages the oldest", () => {
    const w = waitingFinding(
      [
        { receivedAt: "2026-12-04T10:00:00Z", text: "Open Sunday?", hasDraft: false },
        { receivedAt: "2026-12-02T09:00:00Z", text: "Do you do birthday cakes?", hasDraft: true },
      ],
      now,
    );
    expect(w).toEqual({ count: 2, days: 3, quote: "Do you do birthday cakes?", replyReady: true });
  });

  it("cuts a long quote and drops an empty one", () => {
    const long = "a ".repeat(100);
    expect(
      waitingFinding([{ receivedAt: now.toISOString(), text: long, hasDraft: false }], now)?.quote,
    ).toMatch(/…$/);
    expect(
      waitingFinding([{ receivedAt: now.toISOString(), text: "  ", hasDraft: false }], now)?.quote,
    ).toBeNull();
  });
});

describe("the waiting words", () => {
  it("says Walter's lines", () => {
    expect(waitingTitle({ count: 1, days: 3 })).toBe("1 message waiting 3 days");
    expect(waitingTitle({ count: 1, days: 1 })).toBe("1 message waiting 1 day");
    expect(waitingTitle({ count: 1, days: 0 })).toBe("1 message waiting since today");
    expect(waitingTitle({ count: 4, days: 3 })).toBe("4 messages waiting, the oldest 3 days");
    expect(waitedTitle({ count: 1, days: 3 })).toBe("1 message has waited 3 days");
    expect(waitedTitle({ count: 2, days: 3 })).toBe("2 messages have waited up to 3 days");
    expect(waitedTitle({ count: 1, days: 0 })).toBe("1 message is waiting");
    expect(startWithLabel(1)).toBe("Get on top of my DMs · 1 waiting →");
    expect(startWithLabel(3)).toBe("Get on top of my DMs · 3 waiting →");
  });

  it("says whether the reply is ready", () => {
    expect(dmRowLine({ count: 1, days: 3, quote: null, replyReady: true })).toBe(
      "1 message waiting 3 days · reply ready",
    );
    expect(dmRowLine({ count: 1, days: 3, quote: null, replyReady: false })).toMatch(/writing/);
  });
});

describe("findings", () => {
  const waiting = { count: 1, days: 3, quote: "Do you do birthday cakes?", replyReady: true };

  it("lists only what's true", () => {
    const f = findings({ postsFound: 2, connected: ["facebook"], waiting });
    expect(f.map((x) => x.title)).toEqual([
      "Only 2 posts in 30 days",
      "Only on Facebook",
      "1 message waiting 3 days",
    ]);
    expect(f[1]!.line).toBe("People on Instagram, TikTok and Google never see your posts.");
    expect(f[2]!.line).toBe("“Do you do birthday cakes?” is still unanswered.");
  });

  it("drops the posts finding when they post weekly or it isn't known", () => {
    expect(findings({ postsFound: 9, connected: ["facebook"], waiting: null })).toHaveLength(1);
    expect(findings({ postsFound: null, connected: ["facebook"], waiting: null })).toHaveLength(1);
    expect(findings({ postsFound: 0, connected: [], waiting: null })[0]!.title).toBe(
      "No posts in 30 days",
    );
  });

  it("drops one place when there are two", () => {
    expect(
      findings({ postsFound: 9, connected: ["facebook", "instagram"], waiting: null }),
    ).toEqual([]);
  });
});

describe("other words", () => {
  it("names the places not connected", () => {
    expect(othersWords(["tiktok"])).toBe("Facebook, Instagram and Google");
  });
  it("says the posting history", () => {
    expect(postedLast30(null)).toBeNull();
    expect(postedLast30(0)).toBe("You didn’t post in the last 30 days.");
    expect(postedLast30(2)).toBe("You posted 2 times in the last 30 days.");
  });
  it("says the Free home's lines", () => {
    expect(freeMonthHero(2)).toBe("Your 2 saved posts can go out on their own, on every account");
    expect(freeMonthHero(0)).toBe("Your posts can go out on their own, on every account");
    expect(postedSavedLine(1, 2)).toBe("1 posted · 2 saved");
    expect(postTitleNow("Behind the scenes")).toBe("Post “Behind the scenes” now");
  });
});

describe("the message row", () => {
  it("says how many and how long ago", () => {
    expect(waitingCount(1)).toBe("1 message waiting");
    expect(waitingCount(3)).toBe("3 messages waiting");
    expect(agoWords(0)).toBe("today");
    expect(agoWords(1)).toBe("1 day ago");
    expect(agoWords(3)).toBe("3 days ago");
  });
});
