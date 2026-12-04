import { describe, expect, it } from "vitest";
import {
  aboutLine,
  askedLabel,
  combineItemAnswers,
  commonForLabel,
  connectProblem,
  connectReason,
  didntConnectTitle,
  isInAppBrowser,
  kindQuestions,
  questionSeeds,
} from "./first-connect";

describe("isInAppBrowser", () => {
  it("spots Instagram's browser", () => {
    expect(
      isInAppBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.0 (iPhone14,5; iOS 17_0; en_US)",
      ),
    ).toBe("Instagram");
  });
  it("spots Facebook's browser by any of its markers", () => {
    expect(isInAppBrowser("Mozilla/5.0 (iPhone) Mobile/15E148 [FBAN/FBIOS;FBAV/440.0]")).toBe(
      "Facebook",
    );
    expect(
      isInAppBrowser("Mozilla/5.0 (Linux; Android 14) Chrome/120 [FB_IAB/FB4A;FBAV/440]"),
    ).toBe("Facebook");
    expect(isInAppBrowser("Mozilla/5.0 (iPad) FBIOS")).toBe("Facebook");
  });
  it("spots Messenger's and TikTok's browsers too (27 Nov)", () => {
    expect(
      isInAppBrowser("Mozilla/5.0 (iPhone) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/445]"),
    ).toBe("Messenger");
    expect(
      isInAppBrowser(
        "Mozilla/5.0 (iPhone) Mobile/15E148 musical_ly_32.5.0 BytedanceWebview/d8a21c6",
      ),
    ).toBe("TikTok");
  });
  it("never on a computer, nor for apps whose browser doesn't break the connect", () => {
    expect(isInAppBrowser("Mozilla/5.0 FBIOS")).toBeNull();
    expect(isInAppBrowser("Mozilla/5.0 (iPhone) Mobile/15E148 [LinkedInApp]/9.29")).toBeNull();
  });
  it("leaves normal browsers alone", () => {
    expect(
      isInAppBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
      ),
    ).toBeNull();
    expect(isInAppBrowser("Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537.36")).toBeNull();
    expect(isInAppBrowser(null)).toBeNull();
    expect(isInAppBrowser("")).toBeNull();
  });
});

describe("connectProblem", () => {
  it("is nothing without an error", () => {
    expect(connectProblem({ step: "2", connecting: "instagram" }, null)).toBeNull();
  });
  it("is the personal account fix only when Zernio says it's a personal account (Fix 3b)", () => {
    expect(
      connectProblem({ error: "personal_account_not_supported", platform: "instagram" }, "x"),
    ).toEqual({ kind: "instagram-personal" });
  });
  it("gives other Instagram errors a plain reason, never the personal fix (Fix 3b)", () => {
    const expired = connectProblem({ error: "invalid_state", platform: "instagram" }, "x");
    expect(expired).toMatchObject({
      kind: "didnt-connect",
      platform: "instagram",
      reason: "the sign-in link expired",
    });
    expect(connectProblem({ error: "payment_required", platform: "instagram" }, "x")).toMatchObject(
      { kind: "didnt-connect", reason: "it's on our side" },
    );
    expect(
      connectProblem({ error: "connection_failed", platform: "instagram" }, "x"),
    ).toMatchObject({ kind: "didnt-connect", reason: "Instagram is busy, try in a minute" });
    // A bare oauth_denied on Instagram: Instagram stopped the sign-in.
    expect(
      connectProblem(
        { connecting: "instagram", error: "oauth_denied", platform: "instagram" },
        "x",
      ),
    ).toMatchObject({ kind: "didnt-connect", reason: "Instagram stopped the sign-in" });
    // An unknown code: a plain generic sentence, no reason.
    expect(
      connectProblem(
        { connecting: "instagram", error: "whatever", platform: "instagram", error_message: "Raw" },
        "Couldn't connect Instagram: Raw",
      ),
    ).toEqual({
      kind: "didnt-connect",
      platform: "instagram",
      reason: null,
      body: "Something went wrong on Instagram's side. Nothing was saved, so you can try again now.",
    });
  });
  it("never passes Zernio's own words or name along", () => {
    for (const error of ["invalid_state", "oauth_denied", "payment_required", "nope", "x_y"]) {
      const p = connectProblem(
        { error, platform: "tiktok", error_message: "Zernio said: raw" },
        "Couldn't connect TikTok: Zernio said: raw",
      );
      expect(JSON.stringify(p)).not.toMatch(/zernio|raw/i);
    }
  });
  it("is a cancelled sign-in when the owner declined (23 Nov)", () => {
    expect(
      connectProblem({ connecting: "facebook", error: "oauth_denied", platform: "facebook" }, "x"),
    ).toEqual({ kind: "cancelled", platform: "facebook" });
    expect(
      connectProblem(
        {
          connecting: "instagram",
          error: "oauth_denied",
          platform: "instagram",
          platform_error: "access_denied",
        },
        "x",
      ),
    ).toEqual({ kind: "cancelled", platform: "instagram" });
    expect(
      connectProblem(
        { error: "oauth_denied", platform: "instagram", is_user_fixable: "true" },
        "x",
      ),
    ).toEqual({ kind: "cancelled", platform: "instagram" });
  });
  it("tells Facebook's no-Page cases apart (Fix 3b)", () => {
    expect(
      connectProblem(
        {
          error: "no_facebook_pages",
          error_reason: "pages_permission_declined",
          platform: "facebook",
        },
        "x",
      ),
    ).toEqual({ kind: "facebook-no-page", why: "declined" });
    expect(
      connectProblem(
        {
          error: "no_facebook_pages",
          error_reason: "granted_pages_not_listed",
          platform: "facebook",
        },
        "x",
      ),
    ).toEqual({ kind: "facebook-no-page", why: "not-admin" });
    expect(
      connectProblem(
        { error: "no_facebook_pages", error_reason: "no_pages_granted", platform: "facebook" },
        "x",
      ),
    ).toEqual({ kind: "facebook-no-page", why: "unknown" });
    expect(connectProblem({ error: "no_facebook_pages", platform: "facebook" }, "x")).toEqual({
      kind: "facebook-no-page",
      why: "unknown",
    });
  });
  it("is the Solo card when Free's accounts are used (23 Nov)", () => {
    expect(connectProblem({ connect_error: "free_full", platform: "tiktok" }, "x")).toEqual({
      kind: "free-full",
    });
  });
  it("is not a failure when the code was already redeemed", () => {
    expect(
      connectProblem({ connecting: "instagram", error: "code_already_redeemed" }, "x"),
    ).toBeNull();
  });
  it("uses the banner's words for our own connect errors, with the platform for Try again", () => {
    expect(
      connectProblem({ connect_error: "expired", connecting: "tiktok" }, "That link expired."),
    ).toEqual({ kind: "message", text: "That link expired.", platform: "tiktok" });
  });
  it("says it plainly when Zernio sent no platform", () => {
    expect(connectProblem({ error: "internal_error" }, "x")).toMatchObject({
      kind: "message",
      platform: null,
    });
  });
});

describe("connectReason", () => {
  it("is null for a code Zernio's docs don't list, so it reads as generic", () => {
    expect(connectReason("brand_new_code", "Instagram")).toBeNull();
  });
  it("words each known code in the platform's name", () => {
    expect(connectReason("missing_tiktok_permissions", "TikTok")?.body).toContain(
      "TikTok's screen",
    );
    expect(connectReason("account_mismatch", "Facebook")?.reason).toBe(
      "that's a different account",
    );
  });
});

describe("didntConnectTitle", () => {
  it("adds the reason after a colon, or stands alone", () => {
    expect(didntConnectTitle("instagram", "the sign-in link expired")).toBe(
      "Instagram didn't connect: the sign-in link expired",
    );
    expect(didntConnectTitle("facebook", null)).toBe("Facebook didn't connect");
  });
});

describe("commonForLabel", () => {
  it("names the business type", () => {
    expect(commonForLabel("food", "")).toBe("Common for cafés");
    expect(commonForLabel("other", "Dog grooming")).toBe("Common for dog grooming");
    expect(commonForLabel("other", "")).toBe("Common questions");
    expect(commonForLabel(null, "")).toBe("Common questions");
  });
});

describe("questionSeeds", () => {
  const top = [
    { question: "Are you open on Sunday?", count: 9, items: [], unsure: 0 },
    {
      question: "How much is it?",
      count: 14,
      items: [
        { item: "Winter menu box", count: 6 },
        { item: "Oat latte", count: 5 },
        { item: " ", count: 1 },
      ],
      unsure: 2,
    },
    { question: "Do you take walk-ins?", count: 6, items: [], unsure: 0 },
  ];

  it("puts the customers' own questions first, most asked first", () => {
    const seeds = questionSeeds(top, kindQuestions("food"), "Common for cafés");
    expect(seeds.map((s) => s.question)).toEqual([
      "How much is it?",
      "Are you open on Sunday?",
      "Do you take walk-ins?",
    ]);
    expect(seeds[0]).toMatchObject({ asked: 14, tag: "14 people asked", unsure: 2 });
    expect(seeds[0].items).toHaveLength(2);
  });

  it("fills up to 3 from the business type when fewer came in", () => {
    const seeds = questionSeeds(
      [{ question: "When are you open?", count: 1, items: [], unsure: 0 }],
      kindQuestions("food"),
      "Common for cafés",
    );
    expect(seeds.map((s) => [s.question, s.tag])).toEqual([
      ["When are you open?", "1 person asked"],
      ["Do you take reservations?", "Common for cafés"],
      ["Do you deliver?", "Common for cafés"],
    ]);
  });

  it("is the business type's three when none came in", () => {
    expect(questionSeeds([], kindQuestions("beauty"), "Common for salons")).toHaveLength(3);
  });
});

describe("item answers", () => {
  it("reads like the board", () => {
    expect(
      aboutLine(
        [
          { item: "Winter menu box", count: 6 },
          { item: "Oat latte", count: 5 },
          { item: "Birthday cake", count: 3 },
        ],
        2,
      ),
    ).toBe("About: Winter menu box (6) · Oat latte (5) · Birthday cake (3) · not sure which (2)");
    expect(aboutLine([], 0)).toBe("");
    expect(askedLabel(1)).toBe("1 person asked");
  });

  it("combines answered items into one price list", () => {
    expect(
      combineItemAnswers([
        { item: "Winter menu box", answer: "$28, serves 2" },
        { item: "Oat latte", answer: "  " },
        { item: "Birthday cake", answer: "from $45,\n order 2 days ahead" },
      ]),
    ).toBe("Winter menu box: $28, serves 2\nBirthday cake: from $45, order 2 days ahead");
    expect(combineItemAnswers([{ item: "Oat latte", answer: "" }])).toBe("");
  });
});
