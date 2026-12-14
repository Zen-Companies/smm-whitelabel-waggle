import { describe, expect, it } from "vitest";
import {
  backPlatform,
  backSucceeded,
  connectBackHref,
  forwardHref,
  safeBackTarget,
  signedInVia,
  switchTarget,
  usesConnectBack,
} from "./connect-back";

describe("usesConnectBack (decision 3)", () => {
  it("covers Instagram, Facebook and TikTok only", () => {
    expect(usesConnectBack("instagram")).toBe(true);
    expect(usesConnectBack("facebook")).toBe(true);
    expect(usesConnectBack("tiktok")).toBe(true);
    expect(usesConnectBack("linkedin")).toBe(false);
  });
});

describe("safeBackTarget", () => {
  it("keeps our return pages with their query", () => {
    expect(safeBackTarget("/setup?connecting=instagram")).toBe("/setup?connecting=instagram");
    expect(safeBackTarget("/connect/done?platform=tiktok&back=%2Fsetup")).toBe(
      "/connect/done?platform=tiktok&back=%2Fsetup",
    );
    expect(safeBackTarget("/connect/facebook/return?via=here&back=%2Fconnect")).toBe(
      "/connect/facebook/return?via=here&back=%2Fconnect",
    );
  });
  it("refuses other sites, tricks and unknown pages", () => {
    for (const bad of [
      "https://evil.com/setup",
      "//evil.com/setup",
      "/\\evil.com",
      "/admin",
      "/connect/back?to=%2Fsetup",
      "",
      42,
    ]) {
      expect(safeBackTarget(bad)).toBeNull();
    }
  });
});

describe("connectBackHref and forwardHref", () => {
  it("wraps the real return address and passes Zernio's params on", () => {
    const href = connectBackHref("/setup?connecting=instagram", "tok");
    expect(href).toBe("/connect/back?to=%2Fsetup%3Fconnecting%3Dinstagram&k=tok");
    const back = new URLSearchParams(href.split("?")[1]);
    back.set("connected", "instagram");
    back.set("username", "harbourbeancafe");
    expect(forwardHref(back)).toBe(
      "/setup?connecting=instagram&connected=instagram&username=harbourbeancafe",
    );
  });
  it("never passes on the one-time sign-in or the switch mark", () => {
    const back = new URLSearchParams({
      to: "/connect",
      k: "secret",
      sw: "1",
      error: "oauth_denied",
    });
    expect(forwardHref(back)).toBe("/connect?error=oauth_denied");
  });
  it("a missing or bad target falls back to Connected accounts", () => {
    expect(forwardHref({ to: "https://evil.com" })).toBe("/settings/accounts");
  });
  it("leaves the token out when there is none", () => {
    expect(connectBackHref("/connect", null)).toBe("/connect/back?to=%2Fconnect");
  });
});

describe("backPlatform and backSucceeded", () => {
  it("reads the platform from Zernio, else from our return address", () => {
    expect(backPlatform({ connected: "tiktok" })).toBe("tiktok");
    expect(backPlatform({ to: "/setup?connecting=facebook" })).toBe("facebook");
  });
  it("an error means it didn't connect, unless it's already done", () => {
    expect(backSucceeded({})).toBe(true);
    expect(backSucceeded({ error: "oauth_denied" })).toBe(false);
    expect(backSucceeded({ error: "code_already_redeemed" })).toBe(true);
  });
});

describe("switchTarget", () => {
  it("drops the one-time sign-in and marks the switch", () => {
    expect(
      switchTarget("https://app.gowaggle.ai/connect/back?to=%2Fsetup&k=secret&connected=instagram"),
    ).toBe("https://app.gowaggle.ai/connect/back?to=%2Fsetup&connected=instagram&sw=1");
  });
  it("only for the return page", () => {
    expect(switchTarget("https://app.gowaggle.ai/setup")).toBeNull();
  });
  it("signedInVia reads the mark", () => {
    expect(signedInVia({ sw: "1" })).toBe("switched");
    expect(signedInVia({})).toBe("same_browser");
  });
});
