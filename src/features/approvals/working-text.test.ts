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

describe("a working message stays in the list (4 Dec)", () => {
  it("its row says what Waggle is doing, with the pulsing mark", async () => {
    const { rowState } = await import("./row-note");
    expect(rowState("new", "busy")).toBe("busy");
  });
  it("sits on top while Waggle is on it", async () => {
    const { priorityGroup } = await import("./inbox-groups");
    const now = new Date("2026-12-04T00:00:00Z");
    expect(priorityGroup({ rank: 3, dmWindowClosesAt: null, status: "new" }, now)).toBe("now");
    expect(priorityGroup({ rank: 3, dmWindowClosesAt: null, status: "escalated" }, now)).toBe(
      "also",
    );
  });
});
