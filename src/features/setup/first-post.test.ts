import { describe, expect, it } from "vitest";
import {
  addOthersLine,
  aboutFinding,
  factToAsk,
  FIRST_POST_PLATFORMS,
  firstPostDestinations,
  firstStep,
  FIRST_POST_STEPS,
  freePostDecision,
  MEDIA_REQUIRED_LINE,
  mediaGate,
  mediaRule,
  pagePhotos,
  pickOneFile,
  stepBefore,
} from "./first-post";

describe("the steps (the line and the photo on one page)", () => {
  it("are write, post, live: no separate photo step", () => {
    expect(FIRST_POST_STEPS).toEqual(["write", "post", "live"]);
  });
  it("open on the writing page, a saved post too; a sent first post opens live", () => {
    expect(firstStep({ saved: false, posted: false })).toBe("write");
    expect(firstStep({ saved: true, posted: true })).toBe("write");
    expect(firstStep({ saved: false, posted: true })).toBe("live");
  });
  it("go back from the post to the writing page, and leave from the writing page", () => {
    expect(stepBefore("post")).toBe("write");
    expect(stepBefore("write")).toBeNull();
    expect(stepBefore("live")).toBeNull();
  });
});

describe("a missing fact, just in time", () => {
  const known = { namePending: false, kindKnown: true, hasPlace: true, done: [] };

  it("asks nothing when nothing is missing", () => {
    expect(factToAsk({ ...known, idea: "Lemon loaf is back Friday", tag: "brand" })).toBeNull();
    expect(factToAsk({ ...known, idea: "Where to find us", tag: "engagement" })).toBeNull();
  });

  it("asks the name first, then the kind, when the account didn't give them", () => {
    const base = { ...known, idea: "Lemon loaf", tag: "engagement" as const };
    expect(factToAsk({ ...base, namePending: true, kindKnown: false })).toBe("name");
    expect(factToAsk({ ...base, namePending: true, kindKnown: false, done: ["name"] })).toBe(
      "kind",
    );
    expect(factToAsk({ ...base, kindKnown: false, done: ["kind"] })).toBeNull();
  });

  it("asks where people find you for brand posts with no place saved", () => {
    const base = { ...known, hasPlace: false, idea: "Lemon loaf is back" };
    expect(factToAsk({ ...base, tag: "brand" })).toBe("place");
    expect(factToAsk({ ...base, tag: "engagement" })).toBeNull();
    expect(factToAsk({ ...base, tag: "brand", done: ["place"] })).toBeNull();
  });

  it("asks it for any tag when the idea is about finding them", () => {
    const base = { ...known, hasPlace: false, tag: "engagement" as const };
    expect(factToAsk({ ...base, idea: "We moved! Come visit the new shop" })).toBe("place");
    expect(factToAsk({ ...base, idea: "Find us at the Saturday market" })).toBe("place");
    expect(factToAsk({ ...base, idea: "Lemon loaf or cinnamon swirl?" })).toBeNull();
  });

  it("knows ideas about finding them", () => {
    expect(aboutFinding("Our new location opens Monday")).toBe(true);
    expect(aboutFinding("where are we? come say hi")).toBe(true);
    expect(aboutFinding("Grand opening this weekend")).toBe(true);
    expect(aboutFinding("Pumpkin pie is here")).toBe(false);
  });
});

describe("photo or video, per platform", () => {
  it("is required on Instagram, optional on Facebook", () => {
    expect(mediaRule(["facebook"])).toBe("optional");
    expect(mediaRule(["instagram"])).toBe("required");
    expect(mediaRule(["facebook", "instagram"])).toBe("required");
  });

  it("holds the page until the photo is there and uploaded", () => {
    expect(mediaGate({ rule: "required", media: "none" })).toEqual({
      ok: false,
      line: MEDIA_REQUIRED_LINE,
    });
    expect(mediaGate({ rule: "optional", media: "none" })).toEqual({ ok: true });
    expect(mediaGate({ rule: "required", media: "ready" })).toEqual({ ok: true });
    expect(mediaGate({ rule: "optional", media: "uploading" })).toEqual({
      ok: false,
      line: "Wait for the upload to finish.",
    });
    expect(mediaGate({ rule: "optional", media: "failed" }).ok).toBe(false);
  });

  it("takes one file, by the composer's types", () => {
    const types = { image: ["image/jpeg", "image/png", "image/webp"], video: ["video/mp4"] };
    const jpg = { type: "image/jpeg", name: "a" };
    const mov = { type: "video/quicktime", name: "b" };
    expect(pickOneFile([jpg], types)).toEqual({ file: jpg, kind: "image", note: null });
    expect(pickOneFile([mov], types)).toMatchObject({ file: mov, kind: "video" });
    const two = pickOneFile([{ type: "image/gif", name: "g" }, jpg, mov], types);
    expect(two).toMatchObject({ file: jpg, kind: "image" });
    expect("note" in two && two.note).toContain("one photo or video");
    expect(pickOneFile([{ type: "image/gif", name: "g" }], types)).toHaveProperty("error");
  });

  it("picks up to 6 photos from the page's recent posts", () => {
    const posts = Array.from({ length: 9 }, (_, i) => ({
      id: `p${i}`,
      picture: i === 2 ? null : `https://cdn.example/${i}.jpg`,
      createdTime: `2026-11-${10 + i}T10:00:00Z`,
      mediaType: i === 3 ? "video" : "image",
    }));
    const picked = pagePhotos(posts);
    expect(picked).toHaveLength(6);
    expect(picked.map((p) => p.id)).toEqual(["p0", "p1", "p3", "p4", "p5", "p6"]);
  });

  it("drops links that aren't https", () => {
    expect(
      pagePhotos([
        { id: "a", picture: "http://x/1.jpg", createdTime: null, mediaType: null },
        { id: "b", picture: "javascript:alert(1)", createdTime: null, mediaType: null },
      ]),
    ).toEqual([]);
  });
});

describe("where the first post goes", () => {
  const accounts = [
    { id: "a2", platform: "instagram", username: "ig", createdAt: "2026-12-02T00:00:00Z" },
    { id: "a1", platform: "facebook", username: "fb", createdAt: "2026-12-01T00:00:00Z" },
    { id: "a3", platform: "tiktok", username: "tt", createdAt: "2026-11-01T00:00:00Z" },
  ];

  it("only Facebook and Instagram", () => {
    expect(FIRST_POST_PLATFORMS).toEqual(["facebook", "instagram"]);
  });

  it("without a card: the platform they connected first, only", () => {
    expect(firstPostDestinations(accounts, true).map((a) => a.id)).toEqual(["a1"]);
  });

  it("paid: every connected Facebook and Instagram", () => {
    expect(firstPostDestinations(accounts, false).map((a) => a.id)).toEqual(["a1", "a2"]);
  });

  it("none when neither is connected", () => {
    expect(firstPostDestinations([accounts[2]], true)).toEqual([]);
  });
});

describe("one free post without a card", () => {
  it("paid owners are unaffected", () => {
    expect(
      freePostDecision({ onFree: false, claimedAt: "2026-12-04", firstPostStatus: "published" }),
    ).toBe("paid");
  });

  it("the first one is free", () => {
    expect(freePostDecision({ onFree: true, claimedAt: null, firstPostStatus: null })).toBe("free");
  });

  it("a second one is refused", () => {
    for (const status of ["published", "publishing", "queued", "scheduled", "partial", null]) {
      expect(
        freePostDecision({ onFree: true, claimedAt: "2026-12-04", firstPostStatus: status }),
      ).toBe("used");
    }
  });

  it("one that failed or was cancelled can be tried again", () => {
    expect(
      freePostDecision({ onFree: true, claimedAt: "2026-12-04", firstPostStatus: "failed" }),
    ).toBe("free");
    expect(
      freePostDecision({ onFree: true, claimedAt: "2026-12-04", firstPostStatus: "cancelled" }),
    ).toBe("free");
  });
});

describe("one post, every account", () => {
  it("names the places not connected yet", () => {
    expect(addOthersLine(["facebook"])).toBe(
      "Add Instagram, TikTok and Google Business Profile, and your next post goes to all of them at once.",
    );
    expect(addOthersLine(["instagram"])).toBe(
      "Add Facebook, TikTok and Google Business Profile, and your next post goes to all of them at once.",
    );
  });
});

describe("+ Add from the preview (owner's feedback 4 Dec)", () => {
  it("without a card opens the plan page that comes back to the post", async () => {
    const { addPlaceHref } = await import("./first-post");
    expect(addPlaceHref("tiktok", true)).toBe("/connect-more?from=first-post&connect=tiktok");
    expect(addPlaceHref("tiktok", false)).toBe("/settings/accounts");
  });
});
