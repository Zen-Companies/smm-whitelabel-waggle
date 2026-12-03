import { describe, expect, it } from "vitest";
import {
  addOthersLine,
  aboutFinding,
  factToAsk,
  FIRST_POST_PLATFORMS,
  firstPostDestinations,
  freePostDecision,
  ideaChips,
  mediaProblem,
  mediaRule,
  pagePhotos,
  VIDEO_MAX_SECONDS,
} from "./first-post";

describe("idea chips", () => {
  it("follow the tag (the board's words table)", () => {
    expect(ideaChips("engagement").map((c) => c.label)).toEqual([
      "Ask a question",
      "This or that?",
      "A customer favourite",
    ]);
    expect(ideaChips("brand").map((c) => c.label)).toEqual([
      "Behind the scenes",
      "Meet the team",
      "Our story",
    ]);
  });
  it("replies uses the engagement ones", () => {
    expect(ideaChips("replies")).toEqual(ideaChips("engagement"));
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

  it("takes JPG, PNG and MP4 up to 1 minute", () => {
    expect(mediaProblem({ type: "image/jpeg", size: 1000 })).toBeNull();
    expect(mediaProblem({ type: "image/png", size: 1000 })).toBeNull();
    expect(mediaProblem({ type: "video/mp4", size: 1000, seconds: 59 })).toBeNull();
    expect(mediaProblem({ type: "video/mp4", size: 1000, seconds: VIDEO_MAX_SECONDS + 1 })).toBe(
      "Use a video up to 1 minute.",
    );
    expect(mediaProblem({ type: "image/gif", size: 1000 })).toBe(
      "Use a JPG or PNG photo, or an MP4 video.",
    );
    expect(mediaProblem({ type: "image/jpeg", size: 6 * 1024 * 1024 })).toBe(
      "Use a photo under 5 MB.",
    );
    expect(mediaProblem({ type: "video/mp4", size: 0 })).toBe("That file is empty.");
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
