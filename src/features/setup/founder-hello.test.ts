import { describe, expect, it } from "vitest";
import {
  FOUNDER_HELLO,
  FOUNDER_HELLO_COOKIE,
  FOUNDER_HELLO_HIDE_SECONDS,
  founderHelloCookieStrings,
  showsFounderHello,
} from "./founder-hello";

describe("showsFounderHello", () => {
  it("shows to a new Owner on Connect", () => {
    expect(showsFounderHello({ role: "owner", invitesFirst: false, hidden: false })).toBe(true);
  });

  it("never shows to someone who came to join a team", () => {
    for (const role of ["admin", "member", "viewer"]) {
      expect(showsFounderHello({ role, invitesFirst: false, hidden: false })).toBe(false);
    }
  });

  it("waits while the team invites have their own screen", () => {
    expect(showsFounderHello({ role: "owner", invitesFirst: true, hidden: false })).toBe(false);
  });

  it("stays away once hidden or watched", () => {
    expect(showsFounderHello({ role: "owner", invitesFirst: false, hidden: true })).toBe(false);
  });
});

describe("founderHelloCookieStrings", () => {
  it("hides for a year and shows again on Undo", () => {
    const { hide, show } = founderHelloCookieStrings();
    expect(hide).toBe(
      `${FOUNDER_HELLO_COOKIE}=1; path=/; max-age=${FOUNDER_HELLO_HIDE_SECONDS}; samesite=lax`,
    );
    expect(FOUNDER_HELLO_HIDE_SECONDS).toBe(31_536_000);
    expect(show).toContain("max-age=0");
  });
});

describe("FOUNDER_HELLO", () => {
  it("plays from a public https address with captions and a first frame served by the app", () => {
    expect(FOUNDER_HELLO.src.startsWith("https://")).toBe(true);
    expect(FOUNDER_HELLO.src.endsWith(".mp4")).toBe(true);
    expect(FOUNDER_HELLO.captions).toMatch(/^\/welcome\/.+\.vtt$/);
    expect(FOUNDER_HELLO.poster).toMatch(/^\/welcome\/.+\.jpg$/);
  });
});
