import { describe, expect, it } from "vitest";
import { paidCheckoutBack, pickerReturns, quietCancelPath } from "./checkout-return";

it("backing out of Checkout after sign-up lands on the same page, no pop-up", () => {
  expect(quietCancelPath("/connect")).toBe("/connect");
  expect(quietCancelPath("/connect?start=solo&upgrade=nudge&checkout=done")).toBe("/connect");
  expect(quietCancelPath("/connect?all=1&start=team")).toBe("/connect?all=1");
});

it("only a path on this site", () => {
  expect(quietCancelPath("https://evil.com")).toBeNull();
  expect(quietCancelPath("//evil.com/welcome")).toBeNull();
  expect(quietCancelPath("/\\evil.com")).toBeNull();
  expect(quietCancelPath(null)).toBeNull();
});

describe("the plan picker's Checkout ends (approved 2 Dec)", () => {
  it("cancel goes back to the picker; paying with a platform opens its connect over the Inbox", () => {
    expect(pickerReturns("tiktok")).toEqual({
      returnTo: "/inbox?upgrade=accounts&platform=tiktok&",
      cancelPath: "/connect-more?connect=tiktok&checkout=cancelled",
    });
    expect(pickerReturns(null)).toEqual({
      returnTo: null,
      cancelPath: "/connect-more?checkout=cancelled",
    });
    expect(pickerReturns("../evil")).toEqual(pickerReturns(null));
  });
});

describe("from setup's 3 saved posts (quiet accounts, 4 Dec)", () => {
  it("paying lands on You're on Solo with the posts scheduled; cancel goes back to the posts' plan page", () => {
    expect(pickerReturns(null, "next-posts")).toEqual({
      returnTo: "/setup/scheduled?",
      cancelPath: "/connect-more?from=next-posts&checkout=cancelled",
    });
    expect(pickerReturns(null, "elsewhere")).toEqual(pickerReturns(null));
  });
});

describe("paidCheckoutBack (the Back rule's exception 1, 11 Dec)", () => {
  it("the DMs path: the screen before the plan offer", () => {
    expect(paidCheckoutBack("/connect-more?from=dms&connect=instagram&checkout=cancelled")).toBe(
      "/setup/answer",
    );
    expect(paidCheckoutBack("/connect-more?from=dms&back=setup&checkout=cancelled")).toBe("/setup");
  });
  it("the engagement path: the next posts", () => {
    expect(paidCheckoutBack("/connect-more?from=next-posts&checkout=cancelled")).toBe(
      "/setup/next-posts",
    );
  });
  it("a way out's plan screen: Today", () => {
    expect(paidCheckoutBack("/connect-more?from=exit&checkout=cancelled")).toBe("/today");
  });
  it("opened from a screen (the first post's + Add): that screen", () => {
    expect(paidCheckoutBack("/setup/first-post")).toBe("/setup/first-post");
  });
});
