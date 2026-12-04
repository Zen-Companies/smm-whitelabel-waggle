import { describe, expect, it } from "vitest";
import {
  HANDOFF_FAILED_PATH,
  HANDOFF_PER_HOUR,
  HANDOFF_TTL_MS,
  handoffLanding,
  handoffPlatform,
  handoffUrl,
  handoffUsable,
  isHandoffToken,
  mayMakeHandoff,
  parseHandoffPlatform,
  switchedLine,
} from "./sign-in-handoff";
import { signInNext } from "./sign-in-next";

const now = new Date("2026-12-04T10:00:00Z");
const TOKEN = "a".repeat(43);

describe("one-time sign-in link (Fix 8)", () => {
  it("works for 10 minutes", () => {
    expect(HANDOFF_TTL_MS).toBe(10 * 60_000);
  });
  it("works once, and not after it expires", () => {
    const fresh = new Date(now.getTime() + HANDOFF_TTL_MS).toISOString();
    expect(handoffUsable({ expires_at: fresh, used_at: null }, now)).toBe(true);
    expect(handoffUsable({ expires_at: fresh, used_at: now.toISOString() }, now)).toBe(false);
    expect(handoffUsable({ expires_at: now.toISOString(), used_at: null }, now)).toBe(false);
    expect(
      handoffUsable({ expires_at: new Date(now.getTime() - 1).toISOString(), used_at: null }, now),
    ).toBe(false);
  });
  it("a login makes only a few an hour", () => {
    expect(mayMakeHandoff(0)).toBe(true);
    expect(mayMakeHandoff(HANDOFF_PER_HOUR - 1)).toBe(true);
    expect(mayMakeHandoff(HANDOFF_PER_HOUR)).toBe(false);
  });
  it("refuses anything that isn't a token as made, unread", () => {
    expect(isHandoffToken(TOKEN)).toBe(true);
    expect(isHandoffToken("Ab-_".repeat(10) + "xyz")).toBe(true);
    expect(isHandoffToken("short")).toBe(false);
    expect(isHandoffToken(`${TOKEN}a`)).toBe(false);
    expect(isHandoffToken("a".repeat(42) + "/")).toBe(false);
    expect(isHandoffToken(null)).toBe(false);
  });
  it("is a link to /auth/handoff on Waggle", () => {
    expect(handoffUrl("https://app.gowaggle.ai/", TOKEN)).toBe(
      `https://app.gowaggle.ai/auth/handoff?token=${TOKEN}`,
    );
  });
  it("lands on Connect for the platform the card stood in for", () => {
    expect(handoffPlatform("Instagram")).toBe("instagram");
    expect(handoffPlatform("Facebook")).toBe("facebook");
    expect(handoffPlatform("Messenger")).toBe("facebook");
    expect(handoffPlatform("TikTok")).toBe("tiktok");
    expect(handoffLanding("instagram")).toBe("/connect?switched=instagram");
    expect(parseHandoffPlatform("facebook")).toBe("facebook");
    expect(parseHandoffPlatform("linkedin")).toBeNull();
    expect(parseHandoffPlatform(["instagram"])).toBeNull();
  });
  it("a used or expired link goes to sign-in, which carries on to Connect", () => {
    const url = new URL(HANDOFF_FAILED_PATH, "https://app.gowaggle.ai");
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("from")).toBe("switch");
    expect(signInNext(url.searchParams.get("next"))).toBe("/connect");
  });
  it("says where they are now", () => {
    expect(switchedLine("Safari", "Instagram")).toBe("You're in Safari now. Connect Instagram.");
  });
});
