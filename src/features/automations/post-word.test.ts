import { describe, expect, it } from "vitest";
import {
  captionForDm,
  parsePostWord,
  postWordAutomation,
  postWordMessage,
  suggestPostWord,
} from "./post-word";
import { ARM_FAILED, armTargets, withArmed } from "./post-word-store";

const caption = "🍰 New: ube cheesecake, ₱180 a slice, only this weekend! #harbourbean";

describe("the post's word (Automations round 2, part C)", () => {
  it("suggests a hashtag, else the product word, else INFO", () => {
    expect(suggestPostWord(caption)).toBe("HARBOURBEAN");
    expect(suggestPostWord("🍰 New: ube cheesecake, ₱180 a slice, only this weekend!")).toBe(
      "CHEESECAKE",
    );
    expect(suggestPostWord("Hi! 🎉")).toBe("INFO");
    expect(suggestPostWord("#2025 sale")).toBe("SALE");
  });

  it("prefers the product's name near the start over the longest word (staging test, 9 Dec)", () => {
    expect(suggestPostWord("New Ube Latte, only ₱180 this week! Available at both branches.")).toBe(
      "UBE",
    );
    expect(
      suggestPostWord("Introducing our Matcha Cloud ☁️ Get yours today at any of our stores"),
    ).toBe("MATCHA");
    expect(suggestPostWord("Come try the Sourdough this Saturday!")).toBe("SOURDOUGH");
    expect(suggestPostWord("50% OFF everything this weekend. Don't miss out!")).toBe("INFO");
    expect(suggestPostWord("₱99 only! Today!")).toBe("INFO");
    const w = suggestPostWord("Our Strawberrycheesecakedeluxe is here and the Mango too");
    expect(w).toBe("MANGO");
    expect(w.length).toBeLessThanOrEqual(12);
  });

  it("writes the DM from the caption only, without tags or links", () => {
    expect(postWordMessage(caption)).toBe(
      "Hi {first name}! New: ube cheesecake, ₱180 a slice, only this weekend!",
    );
    expect(captionForDm("See https://x.ph/a and @friend for more")).toBe("See and for more");
    expect(postWordMessage("")).toBe("Hi {first name}! ");
    const long = `${"Word ".repeat(200)}end.`;
    expect(captionForDm(long, 50).length).toBeLessThanOrEqual(51);
  });

  it("reads the composer's fields: off, on, or what's wrong", () => {
    const get = (f: Record<string, string>) => (k: string) => f[k] ?? null;
    expect(parsePostWord(get({}))).toEqual({ ok: true, value: null });
    expect(
      parsePostWord(get({ postWordOn: "yes", postWord: " special ", postWordMessage: "Hi!" })),
    ).toEqual({ ok: true, value: { word: "SPECIAL", message: "Hi!" } });
    expect(
      parsePostWord(get({ postWordOn: "yes", postWord: "two words", postWordMessage: "Hi" })),
    ).toEqual({ ok: false, error: "One word, letters and numbers only." });
    expect(
      parsePostWord(get({ postWordOn: "yes", postWord: "SPECIAL", postWordMessage: " " })),
    ).toEqual({ ok: false, error: "Write the message they get." });
  });

  it("the automation is for that post only, with Zernio's placeholder", () => {
    expect(
      postWordAutomation({
        word: { word: "SPECIAL", message: "Hi {first name}! ₱180 a slice." },
        accountId: "acc_ig",
        platformPostId: "178",
        caption: "Ube cheesecake ₱180 a slice",
      }),
    ).toEqual({
      name: "Ube cheesecake ₱180 a slice: comment SPECIAL",
      accountId: "acc_ig",
      platformPostId: "178",
      postTitle: "Ube cheesecake ₱180 a slice",
      keywords: ["SPECIAL"],
      matchMode: "word",
      dmMessage: "Hi {{first_name}}! ₱180 a slice.",
      once: true,
    });
  });
});

describe("arming a live post's word", () => {
  const options = {
    instagram: { commentDm: { word: "SPECIAL", message: "Hi" } },
    facebook: { commentDm: { word: "SPECIAL", message: "Hi" } },
    tiktok: { commentDm: { word: "SPECIAL", message: "Hi" } },
  };
  const results = [
    { platform: "instagram", accountId: "acc_ig", status: "published", platformPostId: "178" },
    { platform: "facebook", accountId: "acc_fb", status: "failed", platformPostId: null },
    { platform: "tiktok", accountId: "acc_tt", status: "published", platformPostId: "9" },
  ];

  it("only Instagram/Facebook targets live with a platform id and not made yet", () => {
    expect(armTargets(options, results)).toEqual([
      {
        platform: "instagram",
        accountId: "acc_ig",
        platformPostId: "178",
        word: "SPECIAL",
        message: "Hi",
      },
    ]);
    expect(armTargets({}, results)).toEqual([]);
    expect(armTargets(options, null)).toEqual([]);
  });

  it("records the automation (or a refusal) so it's made once", () => {
    const armed = withArmed(options, "instagram", "acc_ig", "ca_1");
    expect(armed.instagram).toEqual({
      commentDm: { word: "SPECIAL", message: "Hi", armed: { acc_ig: "ca_1" } },
    });
    expect(armTargets(armed, results)).toEqual([]);
    expect(armTargets(withArmed(options, "instagram", "acc_ig", ARM_FAILED), results)).toEqual([]);
    // Other platforms' options stay as they were.
    expect(armed.facebook).toEqual(options.facebook);
  });
});
