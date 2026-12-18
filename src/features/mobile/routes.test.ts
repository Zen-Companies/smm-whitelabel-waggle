import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isLoginPath, toMobileRoute } from "./routes";

beforeEach(() => vi.stubEnv("APP_URL", "https://app.gowaggle.ai"));
afterEach(() => vi.unstubAllEnvs());

describe("toMobileRoute: the website's places as the app's screens", () => {
  it.each([
    ["/setup", "onboarding/setup"],
    ["/setup/answer", "onboarding/answer"],
    ["/setup/next-account", "onboarding/next-account"],
    ["/connect", "connect"],
    ["/connect/try", "onboarding/day"],
    ["/phone", "phone"],
    ["/today", "tabs/today"],
    ["/inbox", "tabs/inbox"],
    ["/contacts", "tabs/contacts"],
    ["/teach", "tabs/teach"],
    ["/teach/business-info", "tabs/teach"],
    ["/more", "tabs/more"],
    ["/plan", "plan-needed"],
    ["/checkout", "plan-needed"],
    ["/brands/closed", "brand-closed"],
  ])("%s → %s", (path, route) => {
    expect(toMobileRoute(path)).toEqual({ route, params: {} });
    expect(toMobileRoute(`https://app.gowaggle.ai${path}/`)).toEqual({ route, params: {} });
  });

  it("every page of setup has its screen (/setup/resume is an old link that only redirects)", () => {
    const setup = fileURLToPath(new URL("../../app/(setup)/setup", import.meta.url));
    const pages = readdirSync(setup, { withFileTypes: true }).filter((d) => d.isDirectory());
    const missing = pages
      .map((page) => page.name)
      .filter((page) => toMobileRoute(`/setup/${page}`).route !== `onboarding/${page}`);
    expect(missing).toEqual(["resume"]);
  });

  it("the query becomes params, without the hash", () => {
    expect(toMobileRoute("/setup/answer?from=dms&n=2#top")).toEqual({
      route: "onboarding/answer",
      params: { from: "dms", n: "2" },
    });
    expect(toMobileRoute("https://app.gowaggle.ai/connect?beta=1")).toEqual({
      route: "connect",
      params: { beta: "1" },
    });
  });

  it.each([
    ["/settings/accounts?connected=x", "/settings/accounts"],
    ["/setup/answer/more", "/setup/answer/more"],
    ["/inbox/items/1", "/inbox/items/1"],
    ["/", "/"],
    ["/constructor", "/constructor"],
    ["/__proto__", "/__proto__"],
  ])("%s has no screen: unknown, with its path only", (path, only) => {
    expect(toMobileRoute(path)).toEqual({ route: "unknown", params: { path: only } });
  });

  it.each([
    ["https://checkout.stripe.com/c/pay?secret=1", "/c/pay"],
    ["https://app.gowaggle.ai.evil.com/inbox?x=1", "/inbox"],
    ["http://app.gowaggle.ai/inbox", "/inbox"],
    ["https://app.gowaggle.ai@evil.com/inbox", "/inbox"],
    ["//evil.com/inbox?x=1", "/inbox"],
    ["/\\evil.com/inbox", "/inbox"],
  ])("%s is another site: unknown, never its query", (url, only) => {
    expect(toMobileRoute(url)).toEqual({ route: "unknown", params: { path: only } });
  });

  it("without APP_URL, paths still map and every full address is another site", () => {
    vi.stubEnv("APP_URL", "");
    expect(toMobileRoute("/today").route).toBe("tabs/today");
    expect(toMobileRoute("https://app.gowaggle.ai/today").route).toBe("unknown");
  });

  it("an address that can't be read is unknown, without its query", () => {
    expect(toMobileRoute("https://[bad?x=1")).toEqual({
      route: "unknown",
      params: { path: "https://[bad" },
    });
  });
});

describe("isLoginPath", () => {
  it("is our own sign-in page only", () => {
    expect(isLoginPath("/login")).toBe(true);
    expect(isLoginPath("/login?next=/inbox")).toBe(true);
    expect(isLoginPath("https://app.gowaggle.ai/login")).toBe(true);
    expect(isLoginPath("https://evil.com/login")).toBe(false);
    expect(isLoginPath("/login/more")).toBe(false);
  });
});
