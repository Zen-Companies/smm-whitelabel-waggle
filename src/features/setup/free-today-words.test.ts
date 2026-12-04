import { describe, expect, it } from "vitest";
import {
  followUpLine,
  followUpTitle,
  notReachingLine,
  onlyConnectedTitle,
  shortAge,
  welcomeBack,
} from "./free-today-words";

describe("Free home words (combined part 4)", () => {
  it("names the real count", () => {
    expect(followUpTitle(13)).toBe("Follow up on these 13");
    expect(followUpTitle(1)).toBe("Follow up on this one");
    expect(followUpLine(true)).toBe("Replies are written and waiting for you.");
    expect(followUpLine(false)).toMatch(/writing the replies/);
  });

  it("ages a row as Walter does", () => {
    const now = new Date("2026-12-05T12:00:00Z");
    expect(shortAge("2026-12-05T11:48:00Z", now)).toBe("12 min");
    expect(shortAge("2026-12-05T11:59:50Z", now)).toBe("1 min");
    expect(shortAge("2026-12-04T16:00:00Z", now)).toBe("20 h");
    expect(shortAge("2026-12-04T11:00:00Z", now)).toBe("1 d");
  });

  it("the one-account banner and the greeting", () => {
    expect(onlyConnectedTitle("Facebook")).toBe("Only Facebook is connected");
    expect(notReachingLine("Instagram")).toBe("Messages on Instagram aren't reaching you here.");
    expect(notReachingLine(null)).toBe("Messages on your other accounts aren't reaching you here.");
    expect(welcomeBack("Sam's Studio")).toBe("Welcome back, Sam's Studio");
    expect(welcomeBack(null)).toBe("Welcome back");
  });
});
