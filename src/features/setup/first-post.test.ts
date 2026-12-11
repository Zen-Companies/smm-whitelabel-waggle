import { describe, expect, it } from "vitest";
import {
  addOthersLine,
  aboutFinding,
  factToAsk,
  canFirstPost,
  firstPostDestinations,
  mediaNeed,
  mediaProblem,
  mediaTypesFor,
  needsConsentFor,
  pagePhotosShown,
  postButtonLabel,
  firstStep,
  FIRST_POST_STEPS,
  becomesFirstPost,
  freePostDecision,
  MEDIA_REQUIRED_LINE,
  mediaGate,
  mediaRule,
  pagePhotos,
  pickOneFile,
  resumeConnect,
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

  it("any platform Waggle posts to (onboarding fix 2), not inbox-only ones", () => {
    for (const p of ["facebook", "instagram", "tiktok", "linkedin", "googlebusiness"]) {
      expect(canFirstPost(p)).toBe(true);
    }
    for (const p of ["whatsapp", "sms", "imap", "reddit", "twitter", "nope"]) {
      expect(canFirstPost(p)).toBe(false);
    }
  });

  it("without a card: the platform they connected first, whatever it is", () => {
    expect(firstPostDestinations(accounts, true).map((a) => a.id)).toEqual(["a3"]);
    expect(firstPostDestinations([accounts[0], accounts[1]], true).map((a) => a.id)).toEqual([
      "a1",
    ]);
  });

  it("TikTok-only and LinkedIn-only owners get a destination", () => {
    expect(firstPostDestinations([accounts[2]], true).map((a) => a.platform)).toEqual(["tiktok"]);
    const li = { id: "l1", platform: "linkedin", username: null, createdAt: "2026-12-03" };
    expect(firstPostDestinations([li], true).map((a) => a.platform)).toEqual(["linkedin"]);
  });

  it("paid: every account Waggle posts to, leaving video-only ones out when others take a photo", () => {
    expect(firstPostDestinations(accounts, false).map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(firstPostDestinations([accounts[2]], false).map((a) => a.id)).toEqual(["a3"]);
  });

  it("none when nothing Waggle posts to is connected", () => {
    const wa = { id: "w", platform: "whatsapp", username: null, createdAt: "2026-12-01" };
    expect(firstPostDestinations([wa], true)).toEqual([]);
  });
});

describe("the photo or video, per platform (onboarding fix 2)", () => {
  it("TikTok needs a video; Instagram a photo or video; LinkedIn and Facebook neither", () => {
    expect(mediaNeed(["tiktok"])).toEqual({ rule: "video", who: "TikTok" });
    expect(mediaNeed(["instagram"])).toEqual({ rule: "required", who: "Instagram" });
    expect(mediaNeed(["linkedin"])).toEqual({ rule: "optional", who: null });
    expect(mediaNeed(["facebook", "linkedin"]).rule).toBe("optional");
    expect(mediaNeed(["facebook", "tiktok"]).rule).toBe("video");
  });

  it("TikTok refuses a photo or no file, with its words", () => {
    expect(mediaGate({ rule: "video", media: "none", who: "TikTok" })).toEqual({
      ok: false,
      line: "TikTok needs a video.",
    });
    expect(mediaGate({ rule: "video", media: "ready", kind: "image", who: "TikTok" }).ok).toBe(
      false,
    );
    expect(mediaGate({ rule: "video", media: "ready", kind: "video", who: "TikTok" })).toEqual({
      ok: true,
    });
  });

  it("the server says the same before posting", () => {
    expect(mediaProblem(["tiktok"], null)).toBe("TikTok needs a video.");
    expect(mediaProblem(["tiktok"], { type: "image" })).toBe("TikTok needs a video.");
    expect(mediaProblem(["tiktok"], { type: "video" })).toBeNull();
    expect(mediaProblem(["instagram"], null)).toBe("Instagram needs a photo or video.");
    expect(mediaProblem(["linkedin"], null)).toBeNull();
    expect(mediaProblem(["facebook"], { type: "image" })).toBeNull();
  });

  it("takes only videos when a video is needed, and says so for a photo", () => {
    const types = { image: ["image/jpeg"], video: ["video/mp4"] } as const;
    const only = mediaTypesFor("video", types);
    expect(only.image).toEqual([]);
    expect(pickOneFile([{ type: "image/jpeg" }], only)).toEqual({
      error: "This post needs a video. Use an MP4, MOV or WebM video.",
    });
    expect(pickOneFile([{ type: "video/mp4" }], only)).toMatchObject({ kind: "video" });
    expect(mediaTypesFor("optional", types)).toBe(types);
  });

  it("shows From your page only where the posts can be listed and a photo fits", () => {
    expect(pagePhotosShown("facebook", "optional")).toBe(true);
    expect(pagePhotosShown("instagram", "required")).toBe(true);
    expect(pagePhotosShown("linkedin", "optional")).toBe(true);
    expect(pagePhotosShown("tiktok", "video")).toBe(false);
    expect(pagePhotosShown("googlebusiness", "optional")).toBe(false);
    expect(pagePhotosShown(null, "optional")).toBe(false);
  });

  it("asks TikTok's consent, and names the button after the one platform", () => {
    expect(needsConsentFor(["tiktok"])).toBe(true);
    expect(needsConsentFor(["linkedin", "facebook"])).toBe(false);
    expect(postButtonLabel(["tiktok"])).toBe("Post to TikTok");
    expect(postButtonLabel(["linkedin"])).toBe("Post to LinkedIn");
    expect(postButtonLabel(["facebook", "instagram"])).toBe("Post now");
  });
});

describe("Free posting by hand (decision 6, 5 Dec)", () => {
  it("is paid with a plan", () => {
    expect(freePostDecision({ onFree: false })).toBe("paid");
  });

  it("is free on Free, the first post and every one after it", () => {
    expect(freePostDecision({ onFree: true })).toBe("free");
  });

  it("keeps the first post as the first one", () => {
    expect(becomesFirstPost(null)).toBe(true);
    expect(becomesFirstPost({ status: "failed" })).toBe(true);
    expect(becomesFirstPost({ status: "cancelled" })).toBe(true);
    for (const status of ["published", "publishing", "queued", "scheduled", "partial"]) {
      expect(becomesFirstPost({ status })).toBe(false);
    }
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

describe("resumeConnect (onboarding P10)", () => {
  it("carries on connecting the platform picked before the card", () => {
    expect(resumeConnect({ connect: "instagram", noCard: false, connected: ["facebook"] })).toBe(
      "instagram",
    );
  });
  it("not before the card is in, nor one connected already, nor anything else", () => {
    expect(
      resumeConnect({ connect: "instagram", noCard: true, connected: ["facebook"] }),
    ).toBeNull();
    expect(
      resumeConnect({ connect: "facebook", noCard: false, connected: ["facebook"] }),
    ).toBeNull();
    expect(resumeConnect({ connect: "myspace", noCard: false, connected: [] })).toBeNull();
    expect(resumeConnect({ connect: null, noCard: false, connected: [] })).toBeNull();
  });
});
