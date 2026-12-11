import { describe, expect, it } from "vitest";
import type { ChatFlow, CommentAutomation, Sequence } from "@/lib/social/types";
import {
  automationsOnCount,
  BUILD_KINDS,
  commentLine,
  filterCounts,
  filterLabel,
  filtersFor,
  followupsLine,
  GOALS,
  goalOpens,
  inboxSuggestions,
  onCountLabel,
  passes,
  toCards,
  wordsList,
  type Filter,
  type WeekMessage,
} from "./cards";

const comment = (over: Partial<CommentAutomation> = {}): CommentAutomation => ({
  id: "c1",
  name: "Booking link on BOOK",
  platform: "instagram",
  trigger: "comment",
  platformPostId: null,
  accountId: "acc",
  keywords: ["BOOK"],
  matchMode: "word",
  dmMessage: "Here's where to book",
  button: null,
  commentReply: null,
  dmMedia: null,
  once: true,
  postTitle: null,
  isActive: true,
  stats: { triggered: 40, dmsSent: 38, dmsFailed: 0, linkClicks: 9 },
  ...over,
});

const flow = (over: Partial<ChatFlow> = {}): ChatFlow => ({
  id: "f1",
  name: "Bookings by message",
  description: "",
  platform: "facebook",
  status: "paused",
  started: 5,
  completed: 2,
  ...over,
});

const sequence: Sequence = {
  id: "s1",
  name: "New customer welcome",
  platform: "whatsapp",
  accountId: "acc",
  status: "draft",
  steps: 2,
  preview: "Hi",
  enrolled: 7,
  completed: 3,
  exited: 1,
};

describe("wordsList", () => {
  it("joins words plainly", () => {
    expect(wordsList([])).toBe("");
    expect(wordsList(["BOOK"])).toBe("BOOK");
    expect(wordsList(["BOOK", "MENU"])).toBe("BOOK or MENU");
    expect(wordsList(["BOOK", "MENU", "PRICE"])).toBe("BOOK, MENU or PRICE");
  });
});

describe("commentLine", () => {
  it("says the word, where and what they get", () => {
    expect(commentLine(comment())).toBe("Anyone who comments BOOK on any post gets your message.");
    expect(commentLine(comment({ platformPostId: "p1" }))).toBe(
      "Anyone who comments BOOK on one post gets your message.",
    );
    expect(commentLine(comment({ keywords: [] }))).toBe(
      "Anyone who comments on any post gets your message.",
    );
  });
  it("reply-only platforms get the public reply", () => {
    expect(commentLine(comment({ platform: "tiktok", dmMessage: null }))).toBe(
      "Anyone who comments BOOK on any post gets your public reply.",
    );
  });
  it("story mentions, story replies and lives", () => {
    expect(commentLine(comment({ trigger: "story_mention", keywords: [] }))).toBe(
      "When someone mentions you in their story, they get your message.",
    );
    expect(commentLine(comment({ trigger: "story_reply" }))).toBe(
      "Anyone who replies to your story with BOOK gets your message.",
    );
    expect(commentLine(comment({ trigger: "live_comment" }))).toBe(
      "Anyone who comments BOOK during your live gets your message.",
    );
  });
});

describe("toCards", () => {
  it("makes one card per automation of every kind, with Zernio's numbers only", () => {
    const cards = toCards({
      comments: [comment()],
      weekLines: { c1: "All posts · this week: 3 sent" },
      flows: [flow()],
      links: [
        flow({
          id: "l1",
          name: "Table QR",
          description: "https://ig.me/m/x?ref=t",
          status: "active",
        }),
      ],
      sequences: [sequence],
    });
    expect(cards.map((c) => c.key)).toEqual(["comment:c1", "flow:f1", "link:l1", "sequence:s1"]);
    expect(cards[0]).toMatchObject({
      on: true,
      results: [
        { n: 38, label: "sent" },
        { n: 9, label: "tapped the link" },
      ],
      week: "All posts · this week: 3 sent",
      platforms: ["instagram"],
    });
    expect(cards[1]).toMatchObject({ on: false, state: "paused" });
    expect(cards[2]).toMatchObject({ on: true, link: "https://ig.me/m/x?ref=t" });
    expect(cards[3]).toMatchObject({
      on: false,
      state: "draft",
      line: "Timed follow-up messages to the people you add: 2 messages.",
    });
  });
  it("a chat draft never turned on is a draft (part 2)", () => {
    const [c] = toCards({
      comments: [comment({ isActive: false })],
      flows: [],
      links: [],
      sequences: [],
      drafts: new Set([comment({}).id]),
    });
    expect(c).toMatchObject({ on: false, state: "draft" });
  });
  it("leaves out link clicks and failures at 0, and never says booked", () => {
    const [c] = toCards({
      comments: [comment({ stats: { triggered: 0, dmsSent: 0, dmsFailed: 0, linkClicks: 0 } })],
      flows: [],
      links: [],
      sequences: [],
    });
    expect(c.results).toEqual([{ n: 0, label: "sent" }]);
    expect(JSON.stringify(c)).not.toMatch(/booked/);
  });
});

describe("filter counts", () => {
  it("counts all, on and off, with the follow-ups card", () => {
    expect(filterCounts([{ on: true }, { on: true }, { on: false }], { on: false })).toEqual({
      all: 4,
      on: 2,
      off: 2,
      drafts: 0,
    });
    expect(filterCounts([], null)).toEqual({ all: 0, on: 0, off: 0, drafts: 0 });
    expect(
      filterCounts(
        [
          { on: false, state: "draft" },
          { on: false, state: "off" },
        ],
        null,
      ),
    ).toEqual({ all: 2, on: 0, off: 1, drafts: 1 });
  });
  it("filters", () => {
    expect(passes("all", false)).toBe(true);
    expect(passes("on", true)).toBe(true);
    expect(passes("on", false)).toBe(false);
    expect(passes("off", false)).toBe(true);
    expect(passes("off", false, true)).toBe(false);
    expect(passes("drafts", false, true)).toBe(true);
    expect(passes("drafts", false)).toBe(false);
  });
  it("follow-ups line", () => {
    expect(followupsLine(20)).toBe(
      "When a lead stops answering for 20 hours, Waggle sends your follow-up once.",
    );
    expect(followupsLine(1)).toContain("1 hour,");
  });
});

describe("goals and kinds", () => {
  it("each goal opens the closest editor today", () => {
    expect(goalOpens("comment_word")).toEqual({ editor: "comment" });
    expect(goalOpens("bookings")).toEqual({ editor: "flow" });
    expect(goalOpens("qr")).toEqual({ editor: "link" });
    expect(goalOpens("welcome")).toEqual({ editor: "sequence" });
    expect(goalOpens("followups")).toEqual({ editor: "followups" });
    expect(goalOpens("giveaway")).toEqual({ href: "/posts?new=1" });
    expect(goalOpens("nope")).toBeNull();
    expect(GOALS).toHaveLength(6);
    expect(GOALS.filter((g) => g.team).map((g) => g.key)).toEqual(["followups"]);
  });
  it("Build one step by step lists the 4 kinds", () => {
    expect(BUILD_KINDS.map((k) => k.editor)).toEqual(["comment", "flow", "sequence", "link"]);
  });
});

describe("inboxSuggestions", () => {
  const msg = (
    text: string,
    sender: string,
    kind = "dm",
    category: string | null = null,
  ): WeekMessage => ({
    text,
    kind,
    category,
    sender,
  });
  const base = {
    kind: "book" as const,
    businessType: "beauty",
    answer: { link: "https://cal.com/x", answer: null },
    dmPlatform: "instagram",
    existing: [],
  };

  it("counts people who asked, once each, and fills the owner's link", () => {
    const out = inboxSuggestions({
      ...base,
      messages: [
        msg("can I book?", "a"),
        msg("book again pls", "a"),
        msg("any slots friday", "b", "comment"),
        msg("BOOK NOW", "c", "comment", "spam"),
      ],
    });
    expect(out[0]).toMatchObject({
      key: "answer:book",
      chip: "2 asked",
      title: "Send your booking link to anyone who comments BOOK",
      draft: {
        keywords: ["BOOK"],
        matchMode: "word",
        dmMessage: "Here's where to book, {first name}: https://cal.com/x",
      },
    });
    expect(out[1]).toMatchObject({ key: "comment_word", chip: "1 comment", draft: null });
  });
  it("nothing without the owner's answer, a DM account, or when the word is taken", () => {
    const messages = [msg("can I book?", "a")];
    expect(inboxSuggestions({ ...base, messages, answer: null })).toEqual([]);
    expect(inboxSuggestions({ ...base, messages, dmPlatform: null })).toEqual([]);
    expect(inboxSuggestions({ ...base, messages, existing: [{ keywords: ["book"] }] })).toEqual([]);
  });
  it("no rows (and no invented numbers) on a quiet week", () => {
    expect(inboxSuggestions({ ...base, messages: [] })).toEqual([]);
  });
});

describe("Automations · N on (its own page, 11 Dec)", () => {
  it("counts every kind that's on, and following up quiet leads", () => {
    expect(
      automationsOnCount({
        comments: [{ isActive: true }, { isActive: false }, { isActive: true }],
        flows: [{ status: "active" }, { status: "draft" }, { status: "paused" }],
        sequences: [{ status: "active" }],
        followupsOn: true,
      }),
    ).toBe(5);
    expect(automationsOnCount({ comments: [], flows: [], sequences: [], followupsOn: false })).toBe(
      0,
    );
    expect(onCountLabel(5)).toBe("5 on");
  });
});

describe("My automations' one filter control (11 Dec)", () => {
  it("names each filter and offers Drafts only when there are some", () => {
    expect(["all", "on", "off", "drafts"].map((f) => filterLabel(f as Filter))).toEqual([
      "All",
      "On",
      "Off",
      "Drafts",
    ]);
    expect(filtersFor({ all: 3, on: 2, off: 1, drafts: 0 })).toEqual(["all", "on", "off"]);
    expect(filtersFor({ all: 4, on: 2, off: 1, drafts: 1 })).toEqual([
      "all",
      "on",
      "off",
      "drafts",
    ]);
  });
});
