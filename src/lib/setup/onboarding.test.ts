import { describe, expect, it } from "vitest";
import { onboardingGate, reopensOnboarding } from "./onboarding";

const base = { enabled: true, done: false, referer: null as string | null };

describe("onboardingGate", () => {
  it("is open when off, or once onboarding is done", () => {
    expect(onboardingGate({ ...base, enabled: false, path: "/settings" })).toEqual({
      kind: "open",
    });
    expect(onboardingGate({ ...base, done: true, path: "/today" })).toEqual({ kind: "open" });
  });

  it("sends a reload or a typed app address back to setup", () => {
    expect(onboardingGate({ ...base, path: "/settings" })).toEqual({
      kind: "resume",
      to: "/setup",
    });
    expect(
      onboardingGate({ ...base, path: "/inbox", referer: "http://localhost:3000/settings" }),
    ).toEqual({ kind: "resume", to: "/setup" });
  });

  it("lets a setup page's own link out (Finish later, Go to my home…) and remembers it", () => {
    for (const from of ["/setup/answer", "/connect", "/connect-more?from=dms", "/checkout?x=1"]) {
      expect(
        onboardingGate({ ...base, path: "/today", referer: `http://localhost:3000${from}` }),
      ).toEqual({ kind: "leave" });
    }
  });

  it("always opens Settings → Account and Staff", () => {
    expect(onboardingGate({ ...base, path: "/settings/account" })).toEqual({ kind: "open" });
    expect(onboardingGate({ ...base, path: "/admin/customers" })).toEqual({ kind: "open" });
  });

  it("does not treat a look-alike path as a setup page", () => {
    expect(
      onboardingGate({ ...base, path: "/today", referer: "http://localhost:3000/setupx" }),
    ).toEqual({ kind: "resume", to: "/setup" });
  });
});

describe("reopensOnboarding (onboarding audit, 10 Dec)", () => {
  it("reopens only a business whose owner left setup through one of its links", () => {
    expect(reopensOnboarding("left")).toBe(true);
    expect(reopensOnboarding("first_win")).toBe(false);
    expect(reopensOnboarding("setup_done")).toBe(false);
    expect(reopensOnboarding("existing")).toBe(false);
    expect(reopensOnboarding(null)).toBe(false);
  });
});
