import { describe, expect, it } from "vitest";
import { CHIP_TONE_CLASS, chipTone, draftReason, reasonChip } from "./reason-chip";

const entry = (over: Partial<Parameters<typeof reasonChip>[0]>) => ({
  status: "escalated",
  kind: "dm",
  text: "Hello?",
  category: null,
  draft: null,
  ...over,
});

describe("reason chips (T71, T72)", () => {
  it("says why a message came to the owner", () => {
    expect(reasonChip(entry({ category: "complaint" }))).toBe("Upset customer");
    // A failed message with no reply is one Waggle couldn't read or answer, not a failed send (3 Dec).
    expect(reasonChip(entry({ status: "failed", category: null }))).toBe("Couldn't read");
    expect(reasonChip(entry({ status: "failed", category: "faq" }))).toBe("No reply written");
    expect(
      reasonChip(entry({ status: "failed", category: "complaint", draft: { needsHuman: false } })),
    ).toBe("Couldn't send");
    expect(reasonChip(entry({ text: "  " }))).toBe("Sent a photo");
    expect(reasonChip(entry({ draft: { needsHuman: true } }))).toBe("Not in your answers");
    expect(reasonChip(entry({ kind: "review", reviewRating: 1 }))).toBe("Upset customer");
    expect(reasonChip(entry({ kind: "call", call: { voicemail: true } }))).toBe("Voicemail");
    expect(reasonChip(entry({ category: "unclear" }))).toBe("Not sure what they want");
    expect(reasonChip(entry({}))).toBe("For you");
  });

  it("tags a reply waiting for approval and says why it waited", () => {
    expect(draftReason({ kind: "dm", category: "lead" })).toEqual({
      tag: "New lead",
      why: "You asked to check these first.",
      urgent: false,
    });
    expect(draftReason({ kind: "review", category: null, reviewRating: 1 })).toMatchObject({
      tag: "Unhappy review",
      urgent: true,
    });
    expect(draftReason({ kind: "comment", category: "complaint" }).urgent).toBe(true);
  });

  it("a complaint's or unclear message's reply waited because it never goes out alone (2 Dec)", () => {
    expect(draftReason({ kind: "comment", category: "complaint" })).toEqual({
      tag: "Upset customer",
      why: "Waggle never sends these on its own.",
      urgent: true,
    });
    expect(draftReason({ kind: "dm", category: "unclear" })).toEqual({
      tag: "Not sure",
      why: "Waggle never sends these on its own.",
      urgent: false,
    });
  });

  it("red only for errors: upset customers and bad reviews are honey (HIG part 2, 8 Dec)", () => {
    expect(chipTone("Couldn't send")).toBe("error");
    expect(chipTone(reasonChip(entry({ category: "complaint" })))).toBe("attention");
    expect(chipTone(reasonChip(entry({ kind: "review", reviewRating: 1 })))).toBe("attention");
    expect(chipTone("Unhappy review")).toBe("attention");
    expect(chipTone("Sent a photo")).toBe("calm");
    expect(CHIP_TONE_CLASS.attention).toBe("bg-honey-tint text-honey-text");
    expect(CHIP_TONE_CLASS.attention).not.toContain("danger");
  });
});
