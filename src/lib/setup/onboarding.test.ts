import { describe, expect, it } from "vitest";
import {
  EXIT_PLAN_PATH,
  exitHome,
  exitLanding,
  isOnboardingExit,
  onboardingGate,
  reopensOnboarding,
} from "./onboarding";

const base = { enabled: true, done: false };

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
    expect(onboardingGate({ ...base, path: "/inbox?x=1" })).toEqual({
      kind: "resume",
      to: "/setup",
    });
  });

  it("never lets a link into the app end onboarding: only the 3 ways out do (owner, 10 Dec)", () => {
    // Whatever page the link was on, an app page mid-onboarding goes back to setup.
    for (const path of ["/today", "/inbox", "/teach/business-info", "/posts"]) {
      expect(onboardingGate({ ...base, path })).toEqual({ kind: "resume", to: "/setup" });
    }
  });

  it("always opens Settings → Account, Settings → Accounts, Your plan and Staff", () => {
    for (const path of [
      "/settings/account",
      "/settings/accounts?connect=facebook",
      "/plan?start=solo",
      "/admin/customers",
    ]) {
      expect(onboardingGate({ ...base, path })).toEqual({ kind: "open" });
    }
  });

  it("does not treat a look-alike path as an open page", () => {
    expect(onboardingGate({ ...base, path: "/plans" })).toEqual({ kind: "resume", to: "/setup" });
    expect(onboardingGate({ ...base, path: "/settings/team" })).toEqual({
      kind: "resume",
      to: "/setup",
    });
  });
});

describe("the ways out (owner, 10 Dec)", () => {
  it("are Finish later and Go to my home (the first win is reached, not chosen)", () => {
    expect(isOnboardingExit("finish_later")).toBe(true);
    expect(isOnboardingExit("go_home")).toBe(true);
    expect(isOnboardingExit("first_win")).toBe(false);
    expect(isOnboardingExit("left")).toBe(false);
    expect(isOnboardingExit(undefined)).toBe(false);
  });

  it("land on a home only", () => {
    expect(exitHome("/today")).toBe("/today");
    expect(exitHome("/catch-up")).toBe("/catch-up");
    expect(exitHome("/inbox?welcome=1")).toBe("/inbox?welcome=1");
    expect(exitHome("/inbox?welcome=1&x=//evil.example")).toBe("/today");
    expect(exitHome("/settings")).toBe("/today");
    expect(exitHome("//evil.example")).toBe("/today");
    expect(exitHome(null)).toBe("/today");
  });
});

describe("reopensOnboarding (onboarding audit, 10 Dec)", () => {
  it("reopens a business whose owner took a way out, then picked where to start", () => {
    expect(reopensOnboarding("left")).toBe(true);
    expect(reopensOnboarding("finish_later")).toBe(true);
    expect(reopensOnboarding("go_home")).toBe(true);
  });
  it("keeps a first win, a finished setup and an older business done", () => {
    expect(reopensOnboarding("first_win")).toBe(false);
    expect(reopensOnboarding("setup_done")).toBe(false);
    expect(reopensOnboarding("existing")).toBe(false);
    expect(reopensOnboarding(null)).toBe(false);
  });
  it("never reopens a business whose setup is finished (Skip for now, or finished then left)", () => {
    expect(reopensOnboarding("finish_later", true)).toBe(false);
    expect(reopensOnboarding("go_home", true)).toBe(false);
    expect(reopensOnboarding("left", true)).toBe(false);
  });
});

describe("exitLanding (onboarding P5, 11 Dec)", () => {
  it("without a card, every way out goes to onboarding's plan screen first", () => {
    expect(exitLanding({ noCard: true, offer: true, to: "/today" })).toBe(EXIT_PLAN_PATH);
    expect(exitLanding({ noCard: true, offer: true, to: "/catch-up" })).toBe(EXIT_PLAN_PATH);
    expect(EXIT_PLAN_PATH).toBe("/connect-more?from=exit");
  });

  it("with a card, straight to the home it names", () => {
    expect(exitLanding({ noCard: false, offer: true, to: "/today" })).toBe("/today");
    expect(exitLanding({ noCard: false, offer: true, to: "/inbox?welcome=1" })).toBe(
      "/inbox?welcome=1",
    );
    expect(exitLanding({ noCard: false, offer: true, to: "//evil.example" })).toBe("/today");
  });

  it("a way out on a plan screen already (Not now, stay on Free) never offers it again", () => {
    expect(exitLanding({ noCard: true, offer: false, to: "/today" })).toBe("/today");
  });
});
