import { describe, expect, it } from "vitest";
import { appReturnHref, appReturnLink } from "./connect-app-return";

describe("appReturnHref", () => {
  it("is /connect/done, marked for the app", () => {
    expect(appReturnHref("instagram")).toBe("/connect/done?app=1&platform=instagram");
  });
});

describe("appReturnLink", () => {
  it("says which platform came back", () => {
    expect(appReturnLink({ app: "1", platform: "instagram" })).toBe(
      "waggle://connect/done?platform=instagram",
    );
    expect(appReturnLink({ platform: ["xads", "evil"] })).toBe(
      "waggle://connect/done?platform=xads",
    );
  });

  it("and what stopped it, as a short code", () => {
    expect(appReturnLink({ platform: "facebook", error: "no_facebook_pages" })).toBe(
      "waggle://connect/done?platform=facebook&error=no_facebook_pages",
    );
  });

  it("an earlier request that already finished it is not an error", () => {
    expect(appReturnLink({ platform: "tiktok", error: "code_already_redeemed" })).toBe(
      "waggle://connect/done?platform=tiktok",
    );
  });

  it("an error in any other shape still says it failed, without its words", () => {
    for (const error of ["Bad token: eyJhbGci", "a&platform=x", "x".repeat(61), "<script>"]) {
      expect(appReturnLink({ platform: "tiktok", error })).toBe(
        "waggle://connect/done?platform=tiktok&error=unknown",
      );
    }
  });

  it("leaves out a platform it doesn't know and everything else that came along", () => {
    const secrets = { tempToken: "t", connect_token: "c", accountId: "a", error_message: "m" };
    expect(appReturnLink({ platform: "evil://x", ...secrets })).toBe("waggle://connect/done");
    expect(appReturnLink({ platform: "instagram", username: "@harbour", ...secrets })).toBe(
      "waggle://connect/done?platform=instagram",
    );
  });
});
