import { describe, expect, it } from "vitest";
import type { InboxEntry } from "@/features/approvals";
import type { TodayData } from "./data";
import { todayIsWalter, todayLayout, todayNeedsActivity, type TodayLayoutInput } from "./layout";

// Today's layout: what the website's Today rendered from its loads before it moved here (T71, HIG
// part 2, Walter's Today). The phone app gets the same answer.

const now = new Date("2026-12-18T12:00:00Z");

function entry(over: Partial<InboxEntry & { status: string }> = {}): InboxEntry & {
  status: string;
} {
  return {
    itemId: "item-1",
    kind: "dm",
    platform: "instagram",
    authorName: "Maya",
    text: "Open Sunday?",
    receivedAt: "2026-12-18T10:00:00Z",
    category: "faq",
    confidence: 0.9,
    classifierUsed: null,
    draft: null,
    attempts: 0,
    dmWindowClosesAt: null,
    permalink: null,
    hiddenOnPlatformAt: null,
    reviewRecommends: null,
    status: "awaiting_approval",
    ...over,
  };
}

const draft = (id: string, body: string): InboxEntry["draft"] => ({
  id,
  body,
  editedBody: null,
  needsHuman: false,
  needsHumanReason: null,
  facts: ["Open 9 to 5"],
  status: "pending",
  sentAt: null,
  decidedByOwner: false,
  replyVia: "public",
});

function data(over: Partial<TodayData> = {}): TodayData {
  return {
    answeredOnItsOwn: 0,
    newLeads: [],
    ready: [],
    onlyYou: [],
    gaps: [],
    week: { answered: 0, replySeconds: null, leads: 0, spamHidden: 0 },
    accounts: [{ id: "a1", platform: "instagram", name: "harbour", working: true }],
    nextPost: null,
    ...over,
  };
}

const input = (over: Partial<TodayLayoutInput> = {}): TodayLayoutInput => ({
  data: data(),
  now,
  fullName: "Walter White",
  quietPath: false,
  activity: 0,
  postsThisWeek: 0,
  priceTip: null,
  ...over,
});

describe("todayLayout", () => {
  it("nothing connected: one next step, no line, no tiles to fill", () => {
    const d = data({ accounts: [] });
    expect(todayNeedsActivity(d)).toBe(false);
    expect(todayIsWalter(d, true)).toBe(false);
    const layout = todayLayout(input({ data: d, quietPath: true }));
    expect(layout).toMatchObject({
      state: "no-accounts",
      walter: false,
      name: "Walter",
      line: null,
      seeEverything: false,
      watching: [],
      priceTip: null,
    });
    // The website shows no tiles here; the rows are what a busy day would hold.
    expect(layout.phoneRows.map((r) => r.title)).toEqual([
      "New leads",
      "Ready to send",
      "Only you can answer",
    ]);
  });

  it("connected and quiet: Waggle is ready, and no tiles of zeros", () => {
    const d = data();
    expect(todayNeedsActivity(d)).toBe(true);
    const layout = todayLayout(input({ data: d }));
    expect(layout).toMatchObject({
      state: "quiet",
      line: "Waggle is ready. Nothing has come in yet.",
      seeEverything: false,
      watching: ["Instagram"],
      phoneRows: [],
      teachLine: "Your answers cover what people ask.",
    });
  });

  it("caught up: what Waggle did today keeps it from being quiet", () => {
    const d = data({ answeredOnItsOwn: 2, gaps: [{ text: "Parking?", times: 3 }] });
    const layout = todayLayout(input({ data: d, activity: 2 }));
    expect(layout.state).toBe("caught-up");
    expect(layout.line).toBe("Since yesterday, Waggle answered 2 messages on its own.");
    expect(layout.seeEverything).toBe(true);
    expect(layout.teachLine).toBe("1 question to answer, in Your week.");
    expect(layout.phoneRows).toEqual([
      {
        href: "/contacts/leads",
        title: "New leads",
        line: "No new leads since yesterday.",
        count: 0,
      },
      {
        href: "#ready",
        title: "Ready to send",
        line: "Nothing waiting. Waggle sent what it could.",
        count: 0,
        strong: false,
      },
      {
        href: "#only-you",
        title: "Only you can answer",
        line: "Nothing needs you right now.",
        count: 0,
      },
    ]);
  });

  it("busy: replies to send and messages only the owner can answer, 8 at most", () => {
    const ready = Array.from({ length: 10 }, (_, i) =>
      entry({ itemId: `r${i}`, draft: draft(`d${i}`, `Reply ${i}`), kind: i ? "dm" : "comment" }),
    );
    const onlyYou = [
      entry({ itemId: "o1", status: "escalated", category: "complaint", authorName: null }),
      entry({ itemId: "o2", status: "escalated", text: " ", attachments: [{ type: "image" }] }),
    ];
    const d = data({ ready, onlyYou, newLeads: [{ name: "Derek", request: "Selling his condo" }] });
    expect(todayNeedsActivity(d)).toBe(false);
    const layout = todayLayout(input({ data: d }));
    expect(layout.state).toBe("waiting");
    expect(layout.ready.items).toHaveLength(8);
    expect(layout.ready.more).toBe(2);
    expect(layout.ready.sendLabel).toBe("Send");
    expect(layout.ready.items[0]).toEqual({
      itemId: "r0",
      draftId: "d0",
      name: "Maya",
      platform: "instagram",
      where: "Instagram comment",
      ago: "2h ago",
      text: "Open Sunday?",
      media: "Open Sunday?",
      reply: "Reply 0",
      source: "Open 9 to 5",
    });
    expect(layout.onlyYou).toEqual({
      count: 2,
      line: "One upset customer and one photo Waggle couldn't read.",
      rows: [
        {
          itemId: "o1",
          platform: "instagram",
          name: "Someone",
          chip: "Upset customer",
          text: '"Open Sunday?"',
          ago: "2h ago",
        },
        {
          itemId: "o2",
          platform: "instagram",
          name: "Maya",
          chip: "Sent a photo",
          text: "Sent a photo",
          ago: "2h ago",
        },
      ],
    });
    expect(layout.phoneRows.map((r) => [r.title, r.count, r.strong])).toEqual([
      ["New leads", 1, undefined],
      ["Ready to send", 10, true],
      ["Only you can answer", 2, undefined],
    ]);
    expect(layout.phoneRows[0].line).toBe("Derek: Selling his condo.");
  });

  it("Walter's Today: three tiles, the top reply with Approve and send, the prices tip", () => {
    const ready = [1, 2, 3].map((i) => entry({ itemId: `r${i}`, draft: draft(`d${i}`, "Hi") }));
    const d = data({
      ready,
      accounts: [
        { id: "a1", platform: "instagram", name: "harbour", working: true },
        { id: "a2", platform: "facebook", name: "harbour", working: true },
        { id: "a3", platform: "tiktok", name: "harbour", working: false },
      ],
    });
    expect(todayIsWalter(d, true)).toBe(true);
    const layout = todayLayout(
      input({ data: d, quietPath: true, postsThisWeek: 4, priceTip: "3 people asked." }),
    );
    expect(layout).toMatchObject({
      state: "waiting",
      walter: true,
      line: "Instagram and Facebook are in. Here's what needs you.",
      priceTip: "3 people asked.",
      ready: { more: 2, sendLabel: "Approve and send" },
      phoneRows: [
        { href: "/inbox", title: "New messages", count: 3 },
        { href: "#ready", title: "Drafts to approve", count: 3, strong: true },
        { href: "/posts", title: "Posts this week", count: 4 },
      ],
    });
    expect(layout.ready.items.map((i) => i.itemId)).toEqual(["r1"]);
  });
});
