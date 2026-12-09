import { describe, expect, it } from "vitest";
import { checkoutPageHref, parseCheckoutPage, sitePath } from "./checkout-page-link";

describe("the checkout page's address (3 Dec)", () => {
  it("round-trips the plan and the ways back", () => {
    const href = checkoutPageHref({
      plan: "solo",
      interval: "month",
      returnTo: "/inbox?upgrade=accounts&platform=tiktok&",
      cancelPath: "/connect-more?connect=tiktok&checkout=cancelled",
    });
    expect(href.startsWith("/checkout?plan=solo&interval=month&ok=")).toBe(true);
    const q = Object.fromEntries(new URL(href, "http://x").searchParams);
    expect(parseCheckoutPage(q)).toEqual({
      plan: "solo",
      interval: "month",
      returnTo: "/inbox?upgrade=accounts&platform=tiktok&",
      cancelPath: "/connect-more?connect=tiktok&checkout=cancelled",
    });
  });

  it("refuses a plan that isn't sold, and any other site as a way back", () => {
    expect(parseCheckoutPage({ plan: "free" })).toBeNull();
    expect(parseCheckoutPage({ plan: "solo", ok: "https://evil.example/" })).toBeNull();
    expect(parseCheckoutPage({ plan: "solo", ok: "//evil.example/x" })).toBeNull();
    // A bad "no" falls back to the plan picker rather than going anywhere else.
    expect(parseCheckoutPage({ plan: "solo", no: "https://evil.example/" })?.cancelPath).toBe(
      "/connect-more?checkout=cancelled",
    );
  });

  it("only takes paths on this site", () => {
    expect(sitePath("/plan?checkout=cancelled")).toBe("/plan?checkout=cancelled");
    expect(sitePath("/\\evil.example")).toBeNull();
    expect(sitePath("javascript:alert(1)")).toBeNull();
    expect(sitePath(42)).toBeNull();
  });
});

describe("the plan page's from (combined onboarding, 5 Dec)", () => {
  it("round-trips dms, and ignores anything else", () => {
    const href = checkoutPageHref({
      plan: "solo",
      interval: "month",
      returnTo: "/setup/next-account?connect=instagram&",
      cancelPath: "/connect-more?from=dms&checkout=cancelled",
      from: "dms",
    });
    const params = Object.fromEntries(new URL(href, "http://x").searchParams);
    expect(parseCheckoutPage(params)?.from).toBe("dms");
    expect(parseCheckoutPage({ ...params, from: "other" })?.from).toBeUndefined();
  });
});
