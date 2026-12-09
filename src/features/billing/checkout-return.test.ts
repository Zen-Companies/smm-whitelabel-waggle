import { describe, expect, it } from "vitest";
import { pickerReturns, quietCancelPath } from "./checkout-return";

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
