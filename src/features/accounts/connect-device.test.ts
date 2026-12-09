import { describe, expect, it } from "vitest";
import {
  clientDetails,
  CONNECT_CLIENT_MAX,
  deviceLine,
  parseClientPayload,
  parseUserAgent,
  readStoredClient,
} from "./connect-device";

const IG_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 334.0.4.32.98 (iPhone15,2; iOS 18_1; en_US)";
const SAFARI_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const CHROME_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1";
const IPAD =
  "Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1";
const FB_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.50.82;]";
const MESSENGER_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/470.0.0.37.106]";
const TIKTOK_ANDROID =
  "Mozilla/5.0 (Linux; Android 13; SM-G991B Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36 trill_340 BytedanceWebview/d8a21c6";
const LINKEDIN_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]/9.29.5";
const SNAP_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/12.80.0.35 (like Safari/8617.2.4.10.8)";
const CHROME_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const SAMSUNG =
  "Mozilla/5.0 (Linux; Android 13; SAMSUNG SM-A536B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36";
const ANDROID_TABLET =
  "Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const EDGE_WIN =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.70";
const FIREFOX_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:132.0) Gecko/20100101 Firefox/132.0";
const SAFARI_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const CHROME_LINUX =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const CHROMEBOOK =
  "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

describe("parseUserAgent", () => {
  it("Instagram's browser on an iPhone", () => {
    expect(parseUserAgent(IG_IPHONE)).toEqual({
      os: "iOS",
      osVersion: "18.1",
      browser: "WebView",
      browserVersion: null,
      device: "phone",
      model: "iPhone",
      inApp: "Instagram",
    });
  });

  it("Safari and Chrome on an iPhone, Safari on an iPad", () => {
    expect(parseUserAgent(SAFARI_IPHONE)).toMatchObject({
      os: "iOS",
      osVersion: "17.5",
      browser: "Safari",
      browserVersion: "17",
      device: "phone",
      inApp: null,
    });
    expect(parseUserAgent(CHROME_IPHONE)).toMatchObject({
      os: "iOS",
      browser: "Chrome",
      browserVersion: "131",
      inApp: null,
    });
    expect(parseUserAgent(IPAD)).toMatchObject({
      os: "iPadOS",
      osVersion: "16.6",
      device: "tablet",
      model: "iPad",
    });
  });

  it("names the in-app browsers: Facebook, Messenger, TikTok, LinkedIn, other", () => {
    expect(parseUserAgent(FB_ANDROID)).toMatchObject({
      os: "Android",
      osVersion: "14",
      browser: "WebView",
      device: "phone",
      model: "SM-S918B",
      inApp: "Facebook",
    });
    expect(parseUserAgent(MESSENGER_IOS).inApp).toBe("Messenger");
    expect(parseUserAgent(TIKTOK_ANDROID).inApp).toBe("TikTok");
    expect(parseUserAgent(LINKEDIN_IOS).inApp).toBe("LinkedIn");
    expect(parseUserAgent(SNAP_IOS).inApp).toBe("other");
  });

  it("Android browsers and tablets", () => {
    expect(parseUserAgent(CHROME_ANDROID)).toMatchObject({
      os: "Android",
      osVersion: "14",
      browser: "Chrome",
      browserVersion: "131",
      device: "phone",
      model: "Pixel 8",
      inApp: null,
    });
    expect(parseUserAgent(SAMSUNG)).toMatchObject({
      browser: "Samsung Internet",
      browserVersion: "25",
    });
    expect(parseUserAgent(ANDROID_TABLET).device).toBe("tablet");
  });

  it("computers", () => {
    expect(parseUserAgent(EDGE_WIN)).toMatchObject({
      os: "Windows",
      osVersion: "10/11",
      browser: "Edge",
      browserVersion: "131",
      device: "desktop",
      model: null,
    });
    expect(parseUserAgent(FIREFOX_MAC)).toMatchObject({
      os: "macOS",
      osVersion: "14.5",
      browser: "Firefox",
      browserVersion: "132",
    });
    expect(parseUserAgent(SAFARI_MAC)).toMatchObject({ os: "macOS", browser: "Safari" });
    expect(parseUserAgent(CHROME_LINUX)).toMatchObject({ os: "Linux", browser: "Chrome" });
    expect(parseUserAgent(CHROMEBOOK)).toMatchObject({ os: "ChromeOS", browser: "Chrome" });
  });

  it("nothing known from nothing", () => {
    expect(parseUserAgent(null)).toEqual({
      os: null,
      osVersion: null,
      browser: null,
      browserVersion: null,
      device: "desktop",
      model: null,
      inApp: null,
    });
    expect(parseUserAgent("curl/8.4.0").os).toBeNull();
  });
});

describe("parseClientPayload", () => {
  const enc = (v: unknown) => encodeURIComponent(JSON.stringify(v));

  it("reads what the browser sends", () => {
    const p = {
      vw: 390,
      vh: 844,
      dpr: 3,
      lang: "en-US",
      tz: "Asia/Manila",
      cookies: true,
      standalone: false,
      ms: 8200,
    };
    expect(parseClientPayload(enc(p))).toEqual(p);
  });

  it("refuses anything off: not JSON, odd values, too big", () => {
    expect(parseClientPayload(undefined)).toBeNull();
    expect(parseClientPayload("%%%")).toBeNull();
    expect(parseClientPayload(enc({ vw: -1 }))).toBeNull();
    expect(parseClientPayload(enc({ lang: "<script>" }))).toBeNull();
    expect(parseClientPayload(enc({ tz: "a b" }))).toBeNull();
    expect(parseClientPayload("x".repeat(CONNECT_CLIENT_MAX + 1))).toBeNull();
  });
});

describe("clientDetails and deviceLine", () => {
  it("joins the agent and the payload, and stays well under 2 KB", () => {
    const c = clientDetails(IG_IPHONE, {
      vw: 390,
      vh: 844,
      dpr: 3,
      lang: "en-US",
      tz: "America/New_York",
      cookies: true,
      standalone: false,
    });
    expect(c).toMatchObject({
      os: "iOS",
      os_version: "18.1",
      in_app: "Instagram",
      viewport: { w: 390, h: 844 },
      dpr: 3,
      language: "en-US",
      timezone: "America/New_York",
    });
    expect(JSON.stringify(c).length).toBeLessThan(2048);
    expect(deviceLine(c, null)).toBe("iPhone · iOS 18.1 · Instagram in-app browser · 390×844");
  });

  it("without a payload: the agent only", () => {
    const c = clientDetails(EDGE_WIN, null);
    expect(c.viewport).toBeNull();
    expect(deviceLine(c, null)).toBe("Computer · Windows 10/11 · Edge 131");
  });

  it("older tries with no client: parsed from the stored user agent", () => {
    expect(deviceLine(null, CHROME_ANDROID)).toBe("Pixel 8 · Android 14 · Chrome 131");
    expect(deviceLine(null, null)).toBeNull();
  });

  it("says a home-screen app and cookies off", () => {
    const c = clientDetails(SAFARI_IPHONE, { standalone: true, cookies: false });
    expect(deviceLine(c, null)).toBe(
      "iPhone · iOS 17.5 · Safari 17 · home-screen app · cookies off",
    );
  });

  it("reads a stored client back, dropping what isn't ours", () => {
    expect(readStoredClient({ os: "iOS", viewport: { w: 1, h: 2 } })).toEqual({
      os: "iOS",
      viewport: { w: 1, h: 2 },
    });
    expect(readStoredClient("nope")).toBeNull();
    expect(readStoredClient(null)).toBeNull();
  });
});
