import { describe, expect, it } from "vitest";
import { workingText } from "./working-text";

describe("a message Waggle is still on (4 Dec)", () => {
  it("says what it's doing instead of Answered", () => {
    expect(workingText("new")).toBe("Waggle is reading this message…");
    expect(workingText("classified")).toBe("Waggle is writing a reply…");
    expect(workingText("drafted")).toBe("Waggle is checking the reply…");
  });
  it("nothing once it's done or with the owner", () => {
    for (const s of ["sent", "handled", "escalated", "failed", "sending"]) {
      expect(workingText(s)).toBeNull();
    }
  });
});
