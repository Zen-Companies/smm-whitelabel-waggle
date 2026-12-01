import { describe, expect, it } from "vitest";
import {
  ASK_ONLY_CATEGORIES,
  CONFIGURABLE_CATEGORIES,
  FIXED_BEHAVIOUR,
  modeAllowed,
  modeDescription,
  modesFor,
  SETTABLE_CATEGORIES,
} from "./autonomy";

describe("reply settings (drafts for unclear messages and complaints, 2 Dec)", () => {
  it("the owner sets questions, leads, unclear messages and complaints; spam stays fixed", () => {
    expect(SETTABLE_CATEGORIES).toEqual(["faq", "lead", "unclear", "complaint"]);
    expect(Object.keys(FIXED_BEHAVIOUR)).toEqual(["spam"]);
  });

  it("questions and leads have all three modes", () => {
    for (const c of CONFIGURABLE_CATEGORIES) {
      expect(modesFor(c)).toEqual(["off", "approve", "auto"]);
      expect(modeAllowed(c, "auto")).toBe(true);
    }
  });

  it("unclear messages and complaints are Off or Ask me first, never Auto-reply", () => {
    for (const c of ASK_ONLY_CATEGORIES) {
      expect(modesFor(c)).toEqual(["off", "approve"]);
      expect(modeAllowed(c, "off")).toBe(true);
      expect(modeAllowed(c, "approve")).toBe(true);
      expect(modeAllowed(c, "auto")).toBe(false);
    }
  });

  it("says what Ask me first does for each", () => {
    expect(modeDescription("unclear", "approve")).toMatch(/one short question/);
    expect(modeDescription("complaint", "approve")).toMatch(/apology/);
    expect(modeDescription("complaint", "off")).toBe(
      "No suggested reply: these come straight to you.",
    );
    expect(modeDescription("faq", "auto")).toMatch(/go out on their own/);
  });
});
