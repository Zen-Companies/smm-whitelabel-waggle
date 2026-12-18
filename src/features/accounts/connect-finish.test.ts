import { describe, expect, it } from "vitest";
import {
  FINISH_ENDED_PATH,
  FINISH_LINK_TTL_MS,
  FINISH_LINKS_PER_HOUR,
  finishEmailCopy,
  finishErrorText,
  finishLanding,
  finishLinkUrl,
  finishLinkUsable,
  finishSentText,
  finishStartedLine,
  firstNameOf,
  isFinishPlatform,
  isFinishToken,
  mayMakeFinishLink,
  parseFinishEnded,
  unfinishedBesideFinish,
} from "./connect-finish";

const now = new Date("2026-12-09T10:00:00Z");
const TOKEN = "a".repeat(43);

describe("Finish on my computer: the link's rules", () => {
  it("works 30 minutes, 3 an hour", () => {
    expect(FINISH_LINK_TTL_MS).toBe(30 * 60_000);
    expect(FINISH_LINKS_PER_HOUR).toBe(3);
    expect(mayMakeFinishLink(0)).toBe(true);
    expect(mayMakeFinishLink(2)).toBe(true);
    expect(mayMakeFinishLink(3)).toBe(false);
  });

  it("says why it wasn't sent", () => {
    expect(finishErrorText("limit")).toBe("That's a few links in an hour. Try again later.");
    expect(finishErrorText("failed")).toBe("Couldn't send it. Please try again.");
  });

  it("works once and until it expires", () => {
    const later = new Date(now.getTime() + FINISH_LINK_TTL_MS).toISOString();
    expect(finishLinkUsable({ expires_at: later, used_at: null }, now)).toBe(true);
    expect(finishLinkUsable({ expires_at: later, used_at: now.toISOString() }, now)).toBe(false);
    expect(finishLinkUsable({ expires_at: now.toISOString(), used_at: null }, now)).toBe(false);
    expect(
      finishLinkUsable({ expires_at: later, used_at: null }, new Date(now.getTime() + 31 * 60_000)),
    ).toBe(false);
  });

  it("takes only a token as made", () => {
    expect(isFinishToken(TOKEN)).toBe(true);
    expect(isFinishToken("a".repeat(42))).toBe(false);
    expect(isFinishToken(`${"a".repeat(42)}=`)).toBe(false);
    expect(isFinishToken(null)).toBe(false);
    expect(isFinishToken(["x"])).toBe(false);
  });

  it("only the three platforms whose sign-in opens an app", () => {
    expect(isFinishPlatform("instagram")).toBe(true);
    expect(isFinishPlatform("facebook")).toBe(true);
    expect(isFinishPlatform("tiktok")).toBe(true);
    expect(isFinishPlatform("threads")).toBe(false);
    expect(isFinishPlatform(undefined)).toBe(false);
  });

  it("builds the email's link", () => {
    expect(finishLinkUrl("https://app.gowaggle.ai/", TOKEN)).toBe(
      `https://app.gowaggle.ai/connect/finish?t=${TOKEN}`,
    );
  });

  it("lands on setup's Connect, or Settings once there's an account or setup is done", () => {
    expect(finishLanding("instagram", { setupDone: false, hasAccounts: false })).toBe(
      "/connect?finish=instagram&before=instagram",
    );
    expect(finishLanding("tiktok", { setupDone: false, hasAccounts: false })).toBe(
      "/connect?finish=tiktok&before=tiktok",
    );
    expect(finishLanding("facebook", { setupDone: true, hasAccounts: false })).toBe(
      "/settings/accounts?finish=facebook",
    );
    expect(finishLanding("facebook", { setupDone: false, hasAccounts: true })).toBe(
      "/settings/accounts?finish=facebook",
    );
  });

  it("reads why a link ended, expired by default", () => {
    expect(FINISH_ENDED_PATH).toBe("/connect/finish/ended");
    expect(parseFinishEnded("other-login")).toBe("other-login");
    expect(parseFinishEnded("expired")).toBe("expired");
    expect(parseFinishEnded("anything")).toBe("expired");
  });
});

describe("Finish on my computer: the words", () => {
  it("the email (board C1)", () => {
    const copy = finishEmailCopy({
      firstName: "Sam",
      business: "Harbour Bean Café",
      label: "Instagram",
    });
    expect(copy.subject).toBe("Finish connecting Instagram");
    expect(copy.title).toBe("Finish connecting Instagram");
    expect(copy.body).toBe(
      "Hi Sam, open this on your computer to connect Harbour Bean Café's Instagram. It takes a minute.",
    );
    expect(copy.button).toBe("Finish on this computer");
    expect(copy.small).toBe(
      "The button works once, for 30 minutes. Didn't ask for this? Ignore it.",
    );
  });

  it("the phone after sending (board 3)", () => {
    expect(finishSentText("sam@harbourbean.ph", "Instagram")).toEqual({
      title: "Check your email on your computer",
      body: "We sent a link to sam@harbourbean.ph. Open it on your computer to finish connecting Instagram. It works for 30 minutes.",
    });
  });

  it("the computer's line (board C2)", () => {
    expect(finishStartedLine("Instagram")).toBe(
      "You started this on your phone. Sign in with Instagram here and you're done.",
    );
  });

  it("greets by first name, else 'there'", () => {
    expect(firstNameOf({ full_name: "  Sam Reyes " })).toBe("Sam");
    expect(firstNameOf({})).toBe("there");
    expect(firstNameOf(undefined)).toBe("there");
  });
});

describe("unfinishedBesideFinish (staging test, 9 Dec)", () => {
  const tiktok = { id: "a1", platform: "tiktok" };
  it("the finish link's platform: no old Didn't finish note beside the finish line", () => {
    expect(unfinishedBesideFinish(tiktok, "tiktok")).toBeNull();
  });
  it("another platform, or no finish link: the note stays", () => {
    expect(unfinishedBesideFinish(tiktok, "instagram")).toBe(tiktok);
    expect(unfinishedBesideFinish(tiktok, null)).toBe(tiktok);
    expect(unfinishedBesideFinish(null, "tiktok")).toBeNull();
  });
});
