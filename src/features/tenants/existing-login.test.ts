import { describe, expect, it } from "vitest";
import { existingLoginLinks, isAlreadyRegistered, prefillEmail } from "./existing-login";

describe("isAlreadyRegistered", () => {
  it("spots Supabase's answer by code or words", () => {
    expect(isAlreadyRegistered({ code: "user_already_exists", message: "x" })).toBe(true);
    expect(isAlreadyRegistered({ message: "User already registered" })).toBe(true);
    expect(isAlreadyRegistered({ code: "email_exists" })).toBe(true);
  });
  it("leaves other sign-up errors alone", () => {
    expect(isAlreadyRegistered({ code: "weak_password", message: "Password is too weak" })).toBe(
      false,
    );
    expect(isAlreadyRegistered({ message: "Email rate limit exceeded" })).toBe(false);
  });
});

describe("prefillEmail", () => {
  it("keeps a real email, trimmed", () => {
    expect(prefillEmail(" sam@sunnyside.com ")).toBe("sam@sunnyside.com");
  });
  it("drops anything else", () => {
    expect(prefillEmail("not an email")).toBeUndefined();
    expect(prefillEmail(["a@b.co"])).toBeUndefined();
    expect(prefillEmail(undefined)).toBeUndefined();
    expect(prefillEmail(`${"a".repeat(260)}@b.co`)).toBeUndefined();
  });
});

describe("existingLoginLinks", () => {
  it("fills the email in on Sign in and Forgot your password", () => {
    expect(existingLoginLinks("sam@sunnyside.com")).toEqual({
      signIn: "/login?email=sam%40sunnyside.com",
      forgot: "/forgot?email=sam%40sunnyside.com",
    });
  });
  it("keeps a plan picked on the site as sign-in's next", () => {
    expect(existingLoginLinks("sam@sunnyside.com", { plan: "team" }).signIn).toBe(
      "/login?email=sam%40sunnyside.com&next=%2Fconnect%3Fstart%3Dteam",
    );
  });
  it("keeps a next the form had", () => {
    expect(existingLoginLinks("sam@sunnyside.com", { next: "/setup/first-post" }).signIn).toBe(
      "/login?email=sam%40sunnyside.com&next=%2Fsetup%2Ffirst-post",
    );
  });
  it("leaves out a bad email", () => {
    expect(existingLoginLinks("nope")).toEqual({ signIn: "/login", forgot: "/forgot" });
  });
});
