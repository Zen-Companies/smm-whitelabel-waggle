import { describe, expect, it } from "vitest";
import type { InboxEntry } from "./inbox-data";
import { itemCard, type ItemCardFacts } from "./item-card";

// What sits under an open conversation in the Inbox: the card the website rendered for each case
// before the choice moved here (T40, T41, T42, T67, T72, T82b, 20 Nov, 26 Nov).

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

const facts = (over: Partial<ItemCardFacts> = {}): ItemCardFacts => ({
  automated: false,
  reason: null,
  whatsappClosed: false,
  ...over,
});

describe("itemCard", () => {
  it("an automated sender: a note, whatever the message", () => {
    expect(itemCard(entry({ kind: "call" }), facts({ automated: true }))).toBe("automated");
  });

  it("waiting on the owner: a call, a reply to write on open, a reply to approve", () => {
    expect(itemCard(entry({ kind: "call", status: "escalated" }), facts())).toBe("call");
    expect(itemCard(entry({ status: "awaiting_draft" }), facts())).toBe("draft-on-open");
    expect(itemCard(entry(), facts())).toBe("approval");
  });

  it("a spam comment on a platform that can hide it: the spam card; elsewhere, held", () => {
    const spam = { kind: "comment" as const, category: "spam", status: "escalated" };
    expect(itemCard(entry(spam), facts({ reason: "spam" }))).toBe("spam");
    expect(itemCard(entry({ ...spam, platform: "youtube" }), facts({ reason: "spam" }))).toBe(
      "held",
    );
    expect(itemCard(entry({ ...spam, status: "failed" }), facts({ reason: "spam" }))).toBe("spam");
  });

  it("a WhatsApp chat past its window, before the held card", () => {
    const held = entry({ platform: "whatsapp", status: "escalated" });
    expect(itemCard(held, facts({ whatsappClosed: true, reason: "complaint" }))).toBe(
      "whatsapp-window",
    );
    expect(itemCard(held, facts({ reason: "complaint" }))).toBe("held");
  });

  it("a hidden or spam comment that's dealt with: Unhide's footer", () => {
    const comment = { kind: "comment" as const, status: "sent" };
    expect(
      itemCard(entry({ ...comment, hiddenOnPlatformAt: "2026-12-18T11:00:00Z" }), facts()),
    ).toBe("spam-comment");
    expect(itemCard(entry({ ...comment, category: "spam", status: "ignored" }), facts())).toBe(
      "spam-comment",
    );
    expect(itemCard(entry({ ...comment, category: "spam", status: "handled" }), facts())).toBe(
      "spam-comment",
    );
    expect(itemCard(entry({ ...comment, category: "spam" }), facts())).toBe("sent");
  });

  it("answered: a review's reply, a comment answered in DM, or what happened", () => {
    expect(itemCard(entry({ kind: "review", status: "sent" }), facts())).toBe("review");
    const viaDm = { ...draftOf("dm"), kind: "comment" as const, status: "sent" };
    expect(itemCard(entry(viaDm), facts())).toBe("dm-reply");
    expect(
      itemCard(entry({ ...draftOf("public"), kind: "comment", status: "sent" }), facts()),
    ).toBe("sent");
    for (const status of ["sent", "sending", "handled", "rejected", "new"]) {
      expect(itemCard(entry({ status }), facts())).toBe("sent");
    }
  });
});

function draftOf(replyVia: "public" | "dm") {
  return {
    draft: {
      id: "d1",
      body: "Thanks!",
      editedBody: null,
      needsHuman: false,
      needsHumanReason: null,
      facts: [],
      status: "sent",
      sentAt: "2026-12-18T11:00:00Z",
      decidedByOwner: true,
      replyVia,
    },
  };
}
