import { describe, expect, it } from "vitest";
import {
  ignoredLine,
  ignoredSinceLine,
  ignoringLine,
  initialsOf,
  UNDO_IGNORE_MS,
} from "./ignore-words";

describe("ignore a person: the approved words (9 Dec)", () => {
  it("the undo line in the row's place", () => {
    expect(ignoredLine("Maya R.")).toBe("Maya R. is ignored.");
  });

  it("the line at the top of their conversation", () => {
    expect(ignoringLine("Maya R.")).toBe("You're ignoring Maya R. Waggle doesn't answer them.");
    expect(ignoringLine("Jun Tan")).toBe("You're ignoring Jun Tan. Waggle doesn't answer them.");
  });

  it("Settings › Ignored people: platform and since when, in the viewer's day", () => {
    expect(ignoredSinceLine("Instagram", "2026-12-09T10:00:00Z")).toBe("Instagram · since 9 Dec");
    // 11 PM UTC on 1 Dec is already 2 Dec in Manila.
    expect(ignoredSinceLine("Facebook", "2026-12-01T23:00:00Z", "Asia/Manila")).toBe(
      "Facebook · since 2 Dec",
    );
  });

  it("Undo stays a few seconds", () => {
    expect(UNDO_IGNORE_MS).toBe(6_000);
  });
});

describe("initialsOf", () => {
  it("up to two letters, from words", () => {
    expect(initialsOf("Maya R.")).toBe("MR");
    expect(initialsOf("Jun Tan")).toBe("JT");
    expect(initialsOf("@jun.tan")).toBe("JT");
    expect(initialsOf("carlo")).toBe("C");
    expect(initialsOf("  ")).toBe("?");
  });
});
