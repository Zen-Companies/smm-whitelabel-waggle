import { describe, expect, it } from "vitest";
import {
  BEFORE_CONNECT,
  beforeConnectChecks,
  blockedDetails,
  chromeIntentUrl,
  plainPageUrl,
  deviceOf,
  leaveSteps,
  metaBlockedHere,
  switchNote,
  switchSteps,
  usableHere,
} from "./connect-help";

const UA = {
  instagramIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0 (iPhone15,2; iOS 18_1; en_US; en; scale=3.00; 1179x2556)",
  facebookAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/128.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/480.0.0.0;]",
  chromeDesktop:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36",
  ipad: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
};

describe("deviceOf", () => {
  it("tells iPhone, iPad and Android apart", () => {
    expect(deviceOf(UA.instagramIos)).toBe("ios");
    expect(deviceOf(UA.ipad)).toBe("ios");
    expect(deviceOf(UA.facebookAndroid)).toBe("android");
    expect(deviceOf(UA.chromeDesktop)).toBe("other");
    expect(deviceOf(null)).toBe("other");
  });
});

describe("usableHere", () => {
  const ids = ["facebook", "instagram", "tiktok", "linkedin"] as const;
  it("drops only Instagram and Facebook inside their in-app browsers", () => {
    expect(usableHere(ids, "Instagram")).toEqual(["tiktok", "linkedin"]);
    expect(usableHere(ids, "Facebook")).toEqual(["tiktok", "linkedin"]);
  });
  it("inside TikTok's browser drops TikTok too (27 Nov)", () => {
    expect(usableHere(ids, "TikTok")).toEqual(["linkedin"]);
    expect(usableHere(ids, "Messenger")).toEqual(["tiktok", "linkedin"]);
  });
  it("keeps every tile in a normal browser", () => {
    expect(usableHere(ids, null)).toEqual([...ids]);
  });
});

describe("metaBlockedHere", () => {
  it("blocks a personal-Instagram or cancelled Meta connect inside their browsers", () => {
    expect(metaBlockedHere({ kind: "instagram-personal" }, "Instagram")).toBe(true);
    expect(metaBlockedHere({ kind: "cancelled", platform: "facebook" }, "Instagram")).toBe(true);
    expect(metaBlockedHere({ kind: "cancelled", platform: "instagram" }, "Facebook")).toBe(true);
    expect(metaBlockedHere({ kind: "didnt-connect", platform: "instagram" }, "Instagram")).toBe(
      true,
    );
  });
  it("leaves other problems and normal browsers alone", () => {
    expect(metaBlockedHere({ kind: "cancelled", platform: "tiktok" }, "Instagram")).toBe(false);
    expect(metaBlockedHere({ kind: "cancelled", platform: "tiktok" }, "TikTok")).toBe(true);
    const message = { kind: "message", text: "Something went wrong" };
    expect(metaBlockedHere(message, "Instagram")).toBe(false);
    expect(metaBlockedHere({ kind: "instagram-personal" }, null)).toBe(false);
    expect(metaBlockedHere(null, "Facebook")).toBe(false);
  });
});

describe("leaveSteps", () => {
  it("iPhone: ••• then Open in browser, to Safari", () => {
    const s = leaveSteps("ios");
    expect(s.browser).toBe("Safari");
    expect(s.menu).toBe("•••");
    expect(s.steps.map((x) => x.label)).toEqual([
      "Tap ••• at the top right",
      "Tap Open in browser",
    ]);
  });
  it("Android: ⋮ then Open in Chrome", () => {
    const s = leaveSteps("android");
    expect(s.browser).toBe("Chrome");
    expect(s.steps.map((x) => x.label)).toEqual(["Tap ⋮ at the top right", "Tap Open in Chrome"]);
  });
});

describe("switchSteps", () => {
  it("draws three steps per platform with the reassurance", () => {
    expect(switchSteps("instagram")).toHaveLength(3);
    expect(switchSteps("instagram")[2]?.label).toBe("Account type → Switch to professional");
    expect(switchSteps("facebook")).toHaveLength(3);
    expect(switchNote("instagram")).toBe("Free. Your posts and followers stay the same.");
    // TikTok (launch plan P1-10, 2 Dec).
    expect(switchSteps("tiktok")).toHaveLength(3);
    expect(switchSteps("tiktok")[2]?.label).toBe("Account → Switch to Business Account");
    expect(switchNote("tiktok")).toBe("Free. Your videos and followers stay the same.");
  });
});

describe("plainPageUrl", () => {
  it("keeps the page and only its See all view, nothing else from the address", () => {
    expect(plainPageUrl("https://app.waggle.test/welcome")).toBe("https://app.waggle.test/welcome");
    expect(
      plainPageUrl("https://app.waggle.test/welcome?all=1&error=cancelled&session_id=cs_1#x"),
    ).toBe("https://app.waggle.test/welcome?all=1");
    expect(plainPageUrl("https://app.waggle.test/welcome?before=instagram&trial=started")).toBe(
      "https://app.waggle.test/welcome",
    );
  });
  it("is null for anything that isn't an http(s) address", () => {
    expect(plainPageUrl("javascript:alert(1)")).toBeNull();
    expect(plainPageUrl("nope")).toBeNull();
  });
});

describe("chromeIntentUrl", () => {
  it("hands the same page to Chrome, falling back to it in any browser", () => {
    const url = "https://app.waggle.test/welcome?all=1";
    expect(chromeIntentUrl(url)).toBe(
      "intent://app.waggle.test/welcome?all=1#Intent;scheme=https;" +
        "package=com.android.chrome;S.browser_fallback_url=" +
        encodeURIComponent(url) +
        ";end",
    );
  });
  it("keeps the port and the plain http scheme (local)", () => {
    expect(chromeIntentUrl("http://localhost:3000/connect")).toBe(
      "intent://localhost:3000/connect#Intent;scheme=http;package=com.android.chrome;" +
        "S.browser_fallback_url=http%3A%2F%2Flocalhost%3A3000%2Fconnect;end",
    );
  });
  it("refuses anything that is not a web page", () => {
    expect(chromeIntentUrl("javascript:alert(1)")).toBeNull();
    expect(chromeIntentUrl("not a url")).toBeNull();
  });
});

describe("blockedDetails", () => {
  it("records the app, its browser class and the phone, nothing else", () => {
    expect(blockedDetails("Instagram", "ios")).toEqual({
      platform: "instagram",
      browser_class: "in_app_instagram",
      device: "ios",
    });
    expect(blockedDetails("Facebook", "android").browser_class).toBe("in_app_facebook");
    expect(blockedDetails("Messenger", "ios").browser_class).toBe("in_app_facebook");
    expect(blockedDetails("TikTok", "android")).toEqual({
      platform: "tiktok",
      browser_class: "in_app_tiktok",
      device: "android",
    });
  });
});

describe("Before you connect (TikTok too, 9 Dec)", () => {
  it("opens for Instagram, Facebook and TikTok only", () => {
    expect([...BEFORE_CONNECT].sort()).toEqual(["facebook", "instagram", "tiktok"]);
    expect(BEFORE_CONNECT.has("linkedin")).toBe(false);
  });

  it("TikTok: its needs line, which account to log in to, and the phone tip on a phone", () => {
    expect(beforeConnectChecks("tiktok", "TikTok", true)).toMatchObject({
      checks: [
        "A business account for DMs (not EU or UK)",
        "Log in to your business\u2019s TikTok, the one customers message",
      ],
      tip: "Tip: if TikTok opens its own app, come back to this tab to finish.",
    });
    expect(beforeConnectChecks("tiktok", "TikTok", false).tip).toBeNull();
  });

  it("Instagram keeps its checks", () => {
    expect(beforeConnectChecks("instagram", "Instagram", false).checks).toEqual([
      "A business or creator account, not personal",
      "Log in to your business\u2019s Instagram, the one customers message",
    ]);
  });
});

describe("Before you connect: no surprises (board approved 15 Dec)", () => {
  it("says it asks to log in once, how the phone fills the password, and what it asks next", () => {
    const c = beforeConnectChecks("instagram", "Instagram", true);
    expect(c.login).toBe("Instagram will ask you to log in once.");
    expect(c.password).toBe(
      "Your phone can fill in your Instagram password: tap the \u{1F511} key above the keyboard.",
    );
    expect(c.permission).toBe(
      "Next, Instagram asks to let Waggle read and answer your messages and comments. Nothing is posted without your OK.",
    );
  });

  it("the password line is for phones only", () => {
    expect(beforeConnectChecks("instagram", "Instagram", false).password).toBeNull();
  });

  it("names the platform", () => {
    const c = beforeConnectChecks("tiktok", "TikTok", true);
    expect(c.login).toBe("TikTok will ask you to log in once.");
    expect(c.password).toContain("your TikTok password");
  });
});
