import { describe, expect, it } from "vitest";
import { signedInAway, signInNext } from "./sign-in-next";

it("sign-in goes back to a consent page only, else Settings", () => {
  expect(signInNext("/oauth/consent?authorization_id=abc_123")).toBe(
    "/oauth/consent?authorization_id=abc_123",
  );
  expect(signInNext("https://evil.com")).toBe("/settings");
  expect(signInNext("//evil.com/oauth/consent?authorization_id=a")).toBe("/settings");
  expect(signInNext("/oauth/consent?authorization_id=a&x=//evil")).toBe("/settings");
  expect(signInNext(null)).toBe("/settings");
});

it("sign-in goes back to an invite link", () => {
  expect(signInNext("/invite/abcdefghijklmnopqrstuvwxyz012345")).toBe(
    "/invite/abcdefghijklmnopqrstuvwxyz012345",
  );
  expect(signInNext("/invite/short")).toBe("/settings");
  expect(signInNext("/invite/abcdefghijklmnopqrstuvwxyz012345/../x")).toBe("/settings");
});

it("sign-in goes back to an AI assistant's Add photos page", () => {
  const id = "67823e7d-3796-4cca-ae36-a1aca1db1967";
  expect(signInNext(`/add-photos/${id}`)).toBe(`/add-photos/${id}`);
  expect(signInNext(`/add-photos/${id}/../../settings`)).toBe("/settings");
  expect(signInNext("/add-photos/not-a-uuid")).toBe("/settings");
  expect(signInNext(`//evil.com/add-photos/${id}`)).toBe("/settings");
});

it("sign-in goes back to HighLevel's checkout link (25 Nov), exactly", () => {
  expect(signInNext("/plan?start=solo")).toBe("/plan?start=solo");
  expect(signInNext("/plan?start=team")).toBe("/plan?start=team");
  expect(signInNext("/plan?start=business")).toBe("/settings");
  expect(signInNext("/plan?start=solo&x=//evil")).toBe("/settings");
});

it("Google sign-up from the site's plan card goes to setup's first page with the plan", () => {
  expect(signInNext("/connect?start=solo")).toBe("/connect?start=solo");
  expect(signInNext("/connect?start=team")).toBe("/connect?start=team");
  expect(signInNext("/connect?start=business")).toBe("/settings");
  expect(signInNext("/connect?start=solo&next=//evil.com")).toBe("/settings");
});

it("sign-in goes on to setup step 2, the results email's button (quiet accounts, 4 Dec)", () => {
  expect(signInNext("/setup/first-post")).toBe("/setup/first-post");
  expect(signInNext("/setup/first-post/../../settings")).toBe("/settings");
  expect(signInNext("/setup/first-post?x=//evil.com")).toBe("/settings");
  expect(signInNext("//evil.com/setup/first-post")).toBe("/settings");
});

it("sign-in goes back to the day an owner emailed themselves (17 Dec), exactly", () => {
  expect(signInNext("/connect/try")).toBe("/connect/try");
  expect(signInNext("/connect/try?x=//evil.com")).toBe("/settings");
  expect(signInNext("//evil.com/connect/try")).toBe("/settings");
});

describe("signedInAway (sign-up dead end, 1 Dec)", () => {
  const q = (s: string) => new URLSearchParams(s);
  it("a signed-in owner from the results email goes straight to step 2", () => {
    expect(signedInAway("/login", q("next=%2Fsetup%2Ffirst-post"))).toBe("/setup/first-post");
  });
  it("sends a signed-in person from /signup and /login into the app", () => {
    expect(signedInAway("/signup", q(""))).toBe("/settings");
    expect(signedInAway("/login", q(""))).toBe("/settings");
    expect(signedInAway("/login/", q(""))).toBe("/settings");
  });
  it("keeps an allowed next, and never an outside one", () => {
    expect(signedInAway("/login", q("next=/invite/abcdefghijklmnopqrstuvwxyz"))).toBe(
      "/invite/abcdefghijklmnopqrstuvwxyz",
    );
    expect(signedInAway("/login", q("next=https://evil.example"))).toBe("/settings");
  });
  it("leaves a plan picked on the site to the page, and other pages alone", () => {
    expect(signedInAway("/signup", q("plan=team"))).toBeNull();
    expect(signedInAway("/forgot", q(""))).toBeNull();
    expect(signedInAway("/today", q(""))).toBeNull();
  });
});

it("confirm-and-open pages (fix 1) are followed; lookalikes aren't", () => {
  expect(signInNext("/inbox")).toBe("/inbox");
  expect(signInNext("/today")).toBe("/today");
  const item = "/inbox/items/0d6f2c1a-3b4e-4f5a-9b8c-7d6e5f4a3b2c";
  expect(signInNext(item)).toBe(item);
  expect(signInNext("/inbox/items/x/../../settings/team")).toBe("/settings");
  expect(signInNext("//evil.com/inbox")).toBe("/settings");
});

it("Fix 8: back to Connect after a used or expired sign-in link, exactly", () => {
  expect(signInNext("/connect")).toBe("/connect");
  expect(signInNext("/connect?switched=instagram")).toBe("/settings");
  expect(signInNext("//evil.com/connect")).toBe("/settings");
  expect(signInNext("https://evil.com/connect")).toBe("/settings");
  expect(signedInAway("/login", new URLSearchParams("from=switch&next=%2Fconnect"))).toBe(
    "/connect",
  );
});
