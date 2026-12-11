import { describe, expect, it } from "vitest";
import { headerExit, showsOrgSwitcher } from "./header-exit";

describe("headerExit", () => {
  it("offers Sign out on Connect, where /today would bounce back", () => {
    expect(headerExit("/connect")).toBe("sign-out");
    expect(headerExit("/connect?all=1")).toBe("sign-out");
    expect(headerExit("/connect/")).toBe("sign-out");
  });

  it("leaves /setup to its frame's own Finish later", () => {
    expect(headerExit("/setup")).toBe("none");
    expect(headerExit("/setup?screen=2")).toBe("none");
  });

  it("offers Finish later on the other setup pages", () => {
    expect(headerExit("/setup/first-post")).toBe("finish-later");
    expect(headerExit("/catch-up")).toBe("finish-later");
    expect(headerExit("")).toBe("finish-later");
  });
});

describe("headerExit on the plan screens (onboarding P5)", () => {
  it("leaves the plan screens and the checkout to their own way out", () => {
    expect(headerExit("/connect-more")).toBe("none");
    expect(headerExit("/connect-more?from=exit")).toBe("none");
    expect(headerExit("/checkout?plan=solo")).toBe("none");
  });
});

describe("showsOrgSwitcher", () => {
  it("shows only with two or more organizations", () => {
    expect(showsOrgSwitcher(0)).toBe(false);
    expect(showsOrgSwitcher(1)).toBe(false);
    expect(showsOrgSwitcher(2)).toBe(true);
  });
});
