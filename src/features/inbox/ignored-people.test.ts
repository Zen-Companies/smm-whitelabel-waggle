import { describe, expect, it } from "vitest";
import {
  ignoreAuditSchema,
  ignoredPersonName,
  isIgnoredSender,
  senderKeyOf,
  undoPlan,
} from "./ignored-people";
import { senderKeyFor } from "./sender-key";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const D1 = "44444444-4444-4444-8444-444444444444";

describe("senderKeyOf (ignore a person, 9 Dec)", () => {
  it("is the key stored when the message arrived, for DMs and comments", () => {
    expect(senderKeyOf({ kind: "dm", senderKey: "17841400000000001" })).toBe("17841400000000001");
    expect(senderKeyOf({ kind: "comment", senderKey: "17841400000000001" })).toBe(
      "17841400000000001",
    );
  });

  it("the same person's DM and comment on one account share it (the platform's id)", () => {
    const dm = senderKeyFor({ kind: "dm", email: false, sender: { id: "9876" } });
    const comment = senderKeyFor({ kind: "comment", authorId: "9876", authorName: "maya.r" });
    expect(senderKeyOf({ kind: "dm", senderKey: dm })).toBe(
      senderKeyOf({ kind: "comment", senderKey: comment }),
    );
  });

  it("without a stored key, follows the arrival rule", () => {
    expect(senderKeyOf({ kind: "dm", senderKey: null, participantExternalId: "9876" })).toBe(
      "9876",
    );
    expect(
      senderKeyOf({
        kind: "dm",
        senderKey: "",
        email: true,
        participantExternalId: "Carla@Example.com",
      }),
    ).toBe("carla@example.com");
    expect(senderKeyOf({ kind: "comment", senderKey: null, authorName: "@Maya.R " })).toBe(
      "name:maya.r",
    );
  });

  it("reviews and calls have no person to ignore", () => {
    expect(senderKeyOf({ kind: "review", senderKey: "x" })).toBeNull();
    expect(senderKeyOf({ kind: "call", senderKey: "x" })).toBeNull();
    expect(senderKeyOf({ kind: "dm", senderKey: null })).toBeNull();
  });
});

describe("isIgnoredSender", () => {
  it("only while ignored_at is set", () => {
    expect(isIgnoredSender({ ignored_at: "2026-12-09T10:00:00Z" })).toBe(true);
    expect(isIgnoredSender({ ignored_at: null })).toBe(false);
    expect(isIgnoredSender(null)).toBe(false);
    expect(isIgnoredSender(undefined)).toBe(false);
  });
});

describe("undoPlan (Undo after Ignore)", () => {
  const hidden = [
    { itemId: A, from: "awaiting_approval", draftIds: [D1] },
    { itemId: B, from: "escalated", draftIds: [] },
    { itemId: C, from: "new", draftIds: [] },
  ];

  it("puts each message back to the status it had, with its dropped drafts", () => {
    const current = new Map([
      [A, "ignored"],
      [B, "ignored"],
      [C, "ignored"],
    ]);
    expect(undoPlan(hidden, current)).toEqual([
      { itemId: A, from: "awaiting_approval", draftIds: [D1] },
      { itemId: B, from: "escalated", draftIds: [] },
      { itemId: C, from: "new", draftIds: [] },
    ]);
  });

  it("leaves alone what moved on meanwhile, or is gone", () => {
    const current = new Map([
      [A, "handled"],
      [B, "ignored"],
    ]);
    expect(undoPlan(hidden, current).map((h) => h.itemId)).toEqual([B]);
  });

  it("never restores to a status the Ignore doesn't hide from", () => {
    expect(
      undoPlan(
        [
          { itemId: A, from: "sending", draftIds: [] },
          { itemId: B, from: "sent", draftIds: [] },
        ],
        new Map([
          [A, "ignored"],
          [B, "ignored"],
        ]),
      ),
    ).toEqual([]);
  });
});

describe("ignoreAuditSchema", () => {
  it("reads back what the Ignore saved (ids and statuses only)", () => {
    const parsed = ignoreAuditSchema.safeParse({
      itemId: A,
      socialAccountId: B,
      hidden: [{ itemId: C, from: "awaiting_approval", draftIds: [D1] }],
    });
    expect(parsed.success).toBe(true);
  });

  it("refuses anything else", () => {
    expect(
      ignoreAuditSchema.safeParse({
        itemId: A,
        socialAccountId: B,
        hidden: [{ itemId: C, from: "sent", draftIds: [] }],
      }).success,
    ).toBe(false);
    expect(
      ignoreAuditSchema.safeParse({ itemId: "x", socialAccountId: B, hidden: [] }).success,
    ).toBe(false);
  });
});

describe("ignoredPersonName (Settings › Ignored people, staging test 9 Dec)", () => {
  it("the DM conversation's name wins over the latest comment's handle", () => {
    expect(
      ignoredPersonName({ conversationName: "Sam Rivera", latestAuthorName: "sam.rivera" }),
    ).toBe("Sam Rivera");
  });
  it("no conversation: their latest message's name, else A customer", () => {
    expect(ignoredPersonName({ conversationName: null, latestAuthorName: "sam.rivera" })).toBe(
      "sam.rivera",
    );
    expect(ignoredPersonName({ conversationName: "  ", latestAuthorName: null })).toBe(
      "A customer",
    );
  });
});
