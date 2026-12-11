import { describe, expect, it } from "vitest";
import {
  AI_CARD_HIDE_SECONDS,
  AI_CARD_UNDO_MS,
  aiCardHideCookie,
  aiCardHideCookieStrings,
} from "./ai-card-hide";

describe("Set up with your AI card: hide for a day", () => {
  it("hides for a day, not for good, with a few seconds of Undo", () => {
    expect(AI_CARD_HIDE_SECONDS).toBe(86_400);
    expect(AI_CARD_UNDO_MS).toBe(6_000);
  });

  it("uses one cookie per business", () => {
    const a = aiCardHideCookie("aebd88d8-a9cf-468a-8f4c-a231ecfbee00");
    const b = aiCardHideCookie("10000000-0000-4000-8000-000000000001");
    expect(a).toBe("waggle_ai_card_hidden_aebd88d8-a9cf-468a-8f4c-a231ecfbee00");
    expect(a).not.toBe(b);
  });

  it("never lets odd characters into the cookie name", () => {
    expect(aiCardHideCookie("x; path=/evil")).toBe("waggle_ai_card_hidden_xpathevil");
  });

  it("hides for a day and Undo removes it", () => {
    const { hide, show } = aiCardHideCookieStrings("waggle_ai_card_hidden_t1");
    expect(hide).toBe("waggle_ai_card_hidden_t1=1; path=/; max-age=86400; samesite=lax");
    expect(show).toContain("max-age=0");
    expect(show.startsWith("waggle_ai_card_hidden_t1=;")).toBe(true);
  });
});
