import { describe, expect, it } from "vitest";
import { dropsPublicReply } from "./public-reply";

describe("dropsPublicReply (Zernio can't clear a public reply)", () => {
  it("is true only when a saved reply would be removed", () => {
    expect(dropsPublicReply({ commentReply: "Sent you a DM!" }, {})).toBe(true);
    expect(dropsPublicReply({ commentReply: "Sent you a DM!" }, { commentReply: " " })).toBe(true);
    expect(
      dropsPublicReply({ commentReply: "Sent you a DM!" }, { commentReply: "Check DMs" }),
    ).toBe(false);
    expect(dropsPublicReply({ commentReply: null }, {})).toBe(false);
    expect(dropsPublicReply(undefined, {})).toBe(false);
  });
});
