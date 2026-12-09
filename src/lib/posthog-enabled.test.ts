import { describe, expect, it } from "vitest";
import { isNoReplayPath, posthogEnabled, scrubUrl } from "./posthog-enabled";

describe("posthogEnabled", () => {
  it("sends only from production with a token", () => {
    expect(posthogEnabled({ token: "phc_x", vercelEnv: "production", force: undefined })).toBe(
      true,
    );
  });

  it("sends nothing from staging, previews or local", () => {
    for (const vercelEnv of ["preview", "development", undefined, ""]) {
      expect(posthogEnabled({ token: "phc_x", vercelEnv, force: undefined })).toBe(false);
    }
  });

  it("sends nothing without a token, even on production or forced", () => {
    expect(posthogEnabled({ token: undefined, vercelEnv: "production", force: "1" })).toBe(false);
    expect(posthogEnabled({ token: "  ", vercelEnv: "production", force: undefined })).toBe(false);
  });

  it("the override sends from anywhere for a one-off test", () => {
    expect(posthogEnabled({ token: "phc_x", vercelEnv: undefined, force: "1" })).toBe(true);
    expect(posthogEnabled({ token: "phc_x", vercelEnv: "preview", force: "true" })).toBe(true);
    expect(posthogEnabled({ token: "phc_x", vercelEnv: undefined, force: "0" })).toBe(false);
  });
});

describe("isNoReplayPath", () => {
  it("skips sign-in, password, auth links and checkout", () => {
    for (const p of [
      "/login",
      "/signup",
      "/reset",
      "/forgot",
      "/auth/callback",
      "/checkout",
      "/checkout/return",
      "/plan/checkout",
    ]) {
      expect(isNoReplayPath(p)).toBe(true);
    }
  });

  it("records the rest of the app", () => {
    for (const p of ["/", "/inbox", "/plan", "/settings", "/loginx", "/authors"]) {
      expect(isNoReplayPath(p)).toBe(false);
    }
  });
});

describe("scrubUrl", () => {
  it("drops every query parameter but utm_*, and the hash", () => {
    expect(scrubUrl("https://app.gowaggle.ai/settings?email=a%40b.c&utm_source=ad&token=t#x")).toBe(
      "https://app.gowaggle.ai/settings?utm_source=ad",
    );
    expect(scrubUrl("https://app.gowaggle.ai/inbox")).toBe("https://app.gowaggle.ai/inbox");
  });

  it("keeps relative paths relative", () => {
    expect(scrubUrl("/plan?session_id=cs_1")).toBe("/plan");
  });
});
