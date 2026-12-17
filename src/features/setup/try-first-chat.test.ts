import { describe, expect, it } from "vitest";
import {
  TRY_TURNS,
  CHAT_CLOSING,
  canReply,
  customerTurns,
  quickReplies,
  threadSchema,
} from "./try-first";

const q = (text: string) => ({ from: "customer" as const, text });
const a = (text: string) => ({ from: "business" as const, text });

describe("Try it first: a short conversation (board RTryChat, option A, approved 16 Dec)", () => {
  it("3 customer turns per conversation", () => {
    expect(TRY_TURNS).toBe(3);
    expect(customerTurns([q("Cake?"), a("Yes."), q("Saturday?")])).toBe(2);
  });

  it("the owner can reply until the 3rd answer, then the closing line", () => {
    expect(canReply([])).toBe(true);
    expect(canReply([q("1"), a("1")])).toBe(true);
    expect(canReply([q("1"), a("1"), q("2"), a("2")])).toBe(true);
    expect(canReply([q("1"), a("1"), q("2"), a("2"), q("3"), a("3")])).toBe(false);
    expect(CHAT_CLOSING).toBe(
      "That’s how Waggle answers your customers, only from what you told it.",
    );
  });

  it("quick replies are the starting questions not asked yet (no extra AI)", () => {
    const thread = [q("How much is a haircut?"), a("$30.")];
    expect(
      quickReplies(["How much is a haircut?", "What days are you open?", "Where?"], thread),
    ).toEqual(["What days are you open?", "Where?"]);
    expect(quickReplies(["A", "B"], [q(" a "), a("x"), q("b"), a("y")])).toEqual([]);
  });

  it("the thread sent to the server: checked, earlier turns only, never past the cap", () => {
    expect(threadSchema.safeParse([q("1"), a("1"), q("2"), a("2")]).success).toBe(true);
    expect(threadSchema.safeParse([q("1"), a("1"), q("2"), a("2"), q("3"), a("3")]).success).toBe(
      false,
    );
    expect(threadSchema.safeParse([{ from: "owner", text: "x" }]).success).toBe(false);
    expect(threadSchema.safeParse([q("x".repeat(601))]).success).toBe(false);
    expect(threadSchema.safeParse([q("  ")]).success).toBe(false);
  });
});
