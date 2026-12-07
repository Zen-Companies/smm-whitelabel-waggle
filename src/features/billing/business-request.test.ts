import { describe, expect, it } from "vitest";
import { businessRequestNote, businessRequestSchema, thanksTitle } from "./business-request";

describe("Talk to us", () => {
  it("checks the form", () => {
    const ok = businessRequestSchema.safeParse({
      businessName: "  Sam's Studio ",
      locations: "2-5",
      reachBy: "email",
      note: " ",
    });
    expect(ok.success && ok.data).toEqual({
      businessName: "Sam's Studio",
      locations: "2-5",
      reachBy: "email",
      note: null,
    });
    expect(
      businessRequestSchema.safeParse({ businessName: "", locations: "1", reachBy: "call" })
        .success,
    ).toBe(false);
    expect(
      businessRequestSchema.safeParse({ businessName: "A", locations: "3", reachBy: "call" })
        .success,
    ).toBe(false);
    expect(
      businessRequestSchema.safeParse({ businessName: "A", locations: "1", reachBy: "fax" })
        .success,
    ).toBe(false);
  });
  it("writes the note our team reads", () => {
    expect(
      businessRequestNote({
        businessName: "Sam's Studio",
        locations: "20+",
        reachBy: "text",
        note: "3 salons",
      }),
    ).toEqual({
      title: "Talk to us: Business plan",
      body: "Business: Sam's Studio\nLocations: More than 20\nBest way to reach them: Text\nNote: 3 salons",
    });
    expect(
      businessRequestNote({ businessName: "A", locations: "1", reachBy: "email", note: null }).body,
    ).not.toMatch(/Note/);
  });
  it("thanks by first name", () => {
    expect(thanksTitle("Sam")).toBe("Thanks, Sam");
    expect(thanksTitle(null)).toBe("Thanks");
  });
});
