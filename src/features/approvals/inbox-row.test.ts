import { describe, expect, it } from "vitest";
import type { InboxEntry } from "./inbox-data";
import { inboxRow, type RowMeta } from "./inbox-row";

// An Inbox row as the website's list showed it before the reading moved here (26 Nov).

const now = new Date("2026-12-18T12:00:00Z");

const entry = (over: Partial<InboxEntry & { status: string }> = {}) => ({
  itemId: "item-1",
  kind: "dm" as const,
  platform: "instagram",
  authorName: "Maya" as string | null,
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
  status: "escalated",
  ...over,
});

const meta = (over: Partial<RowMeta> = {}): RowMeta => ({
  newMessages: 0,
  threads: 1,
  posts: 1,
  messages: 1,
  latestAt: "2026-12-18T11:00:00Z",
  automated: false,
  ...over,
});

describe("inboxRow", () => {
  it("a message for the owner: the dot, what's new, and the DM window", () => {
    const row = inboxRow(
      entry({ dmWindowClosesAt: "2026-12-18T14:00:00Z" }),
      meta({ newMessages: 3 }),
      now,
    );
    expect(row).toMatchObject({
      needs: true,
      name: "Maya",
      count: "3 new",
      countNew: true,
      at: "2026-12-18T11:00:00Z",
      subject: null,
      words: "Open Sunday?",
      state: "waiting",
      left: "2 h left",
      closingSoon: true,
    });
  });

  it("an automated sender: no dot, its threads, the empty honeycomb", () => {
    const row = inboxRow(entry({ authorName: null }), meta({ automated: true, threads: 4 }), now);
    expect(row).toMatchObject({
      needs: false,
      name: "A customer",
      count: "4 threads",
      countNew: false,
      state: "off",
      note: "Automated sender",
      left: null,
    });
  });

  it("a found message, outside a row: its own time and no count", () => {
    const row = inboxRow(entry({ status: "sent", text: "" }), undefined, now);
    expect(row).toMatchObject({
      needs: false,
      count: null,
      at: "2026-12-18T10:00:00Z",
      words: "Sent something without words",
    });
  });
});
