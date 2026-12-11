import { describe, expect, it } from "vitest";
import { phoneNext } from "./phone-next";

describe("phoneNext (onboarding audit, 10 Dec)", () => {
  it("goes to Connect by default, and never to another site or /phone again", () => {
    expect(phoneNext(undefined, false)).toBe("/connect");
    expect(phoneNext("", true)).toBe("/connect");
    expect(phoneNext("//evil.example", true)).toBe("/connect");
    expect(phoneNext("https://evil.example", true)).toBe("/connect");
    expect(phoneNext("/phone?next=/settings", true)).toBe("/connect");
  });

  it("without a business, an app page becomes Connect (the staging crash on /settings)", () => {
    expect(phoneNext("/settings", false)).toBe("/connect");
    expect(phoneNext("/today", false)).toBe("/connect");
    expect(phoneNext("/inbox?x=1", false)).toBe("/connect");
    expect(phoneNext("/setup", false)).toBe("/connect");
    expect(phoneNext("/plan?start=team", false)).toBe("/connect?start=team");
    expect(phoneNext("/plan", false)).toBe("/connect");
    expect(phoneNext("/plan?start=Team%20X", false)).toBe("/connect");
  });

  it("without a business, pages that open without one are kept", () => {
    expect(phoneNext("/connect?start=solo", false)).toBe("/connect?start=solo");
    expect(phoneNext("/invite/abcdefghijklmnopqrstuvwxyz", false)).toBe(
      "/invite/abcdefghijklmnopqrstuvwxyz",
    );
  });

  it("with a business, the page asked for opens", () => {
    expect(phoneNext("/settings", true)).toBe("/settings");
    expect(phoneNext("/today", true)).toBe("/today");
  });

  it("doesn't mistake a longer name for a page that opens without a business", () => {
    expect(phoneNext("/connections", false)).toBe("/connect");
    expect(phoneNext("/invitex", false)).toBe("/connect");
  });
});
