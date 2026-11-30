import { describe, expect, it } from "vitest";
import { analyticsPageUrl, authErrorType } from "./site-analytics";

describe("analyticsPageUrl", () => {
  it("keeps the plan, a friend's code and utm_*", () => {
    expect(
      analyticsPageUrl(
        "https://app.gowaggle.ai/signup?plan=solo&ref=ABC123&utm_source=tiktok&utm_campaign=bf_1",
      ),
    ).toBe(
      "https://app.gowaggle.ai/signup?plan=solo&ref=ABC123&utm_source=tiktok&utm_campaign=bf_1",
    );
  });
  it("drops next, codes, tokens and anything else", () => {
    expect(
      analyticsPageUrl(
        "https://app.gowaggle.ai/login?next=%2Foauth%2Fconsent%3Fcode%3Dx&code=secret&token=t&error=google",
      ),
    ).toBe("https://app.gowaggle.ai/login?error=google");
  });
  it("drops kept names whose value isn't plain", () => {
    expect(analyticsPageUrl("https://app.gowaggle.ai/signup?ref=a%40b.com&plan=solo")).toBe(
      "https://app.gowaggle.ai/signup?plan=solo",
    );
  });
  it("has no ? when nothing is kept, and null for a non-web address", () => {
    expect(analyticsPageUrl("https://app.gowaggle.ai/welcome?fbclid=1")).toBe(
      "https://app.gowaggle.ai/welcome",
    );
    expect(analyticsPageUrl("not a url")).toBeNull();
    expect(analyticsPageUrl("javascript:alert(1)")).toBeNull();
  });
});

describe("authErrorType", () => {
  it.each([
    ["The passwords don't match", "password_mismatch"],
    ["Use at least 10 characters", "password_short"],
    ["Enter a valid email", "email_invalid"],
    ["User already registered", "email_taken"],
    ["Wrong email or password.", "wrong_password"],
    ["email rate limit exceeded", "rate_limited"],
    ["Enter your name", "name"],
    ["Password should contain at least one character of each", "password_short"],
    ["Password is known to be weak and easy to guess", "password_rejected"],
    ["Something odd", "other"],
  ])("%s → %s", (message, type) => {
    expect(authErrorType(message)).toBe(type);
  });
});
