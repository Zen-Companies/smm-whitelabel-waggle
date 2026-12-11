import { describe, expect, it } from "vitest";
import type { CatchUpProgress } from "@/features/catch-up/reveal-data";
import {
  READING_FAIL_LIMIT,
  READING_STALL_MS,
  readingHealth,
  readingTiles,
  statAccent,
  readStateOf,
  readTiles,
  resultsProgress,
  STARTING_READ_MS,
  writingLine,
} from "./reading";

const progress = (over: Partial<CatchUpProgress> = {}): CatchUpProgress => ({
  catchUpId: "c1",
  phase: "reading",
  platform: "instagram",
  handle: "sunnyside",
  commentsFound: 14,
  messagesFound: 9,
  waiting: 0,
  capped: false,
  dmAccessMissing: false,
  ...over,
});

describe("readingTiles", () => {
  it("is plain, and still waiting is unknown until sorted", () => {
    const tiles = readingTiles(progress());
    expect(tiles.every((t) => t.tone === "plain")).toBe(true);
    expect(tiles.map((t) => t.value)).toEqual(["14", "9", "–"]);
    expect(tiles[2]).toMatchObject({ label: "still waiting", note: "known when sorted" });
    expect(tiles[0].note).toBe("still counting…");
  });

  it("shows the waiting count once sorted", () => {
    const tiles = readingTiles(progress({ phase: "drafting", waiting: 5 }));
    expect(tiles[2].value).toBe("5");
    expect(tiles[2].note).toBeNull();
  });

  it("leads with the page's own posts once they're listed (quiet accounts, 4 Dec)", () => {
    expect(readingTiles(progress({ postsFound: null })).map((t) => t.key)).not.toContain("posts");
    const tiles = readingTiles(progress({ postsFound: 1 }));
    expect(tiles[0]).toMatchObject({ key: "posts", value: "1", label: "post you made" });
    expect(readingTiles(progress({ postsFound: 2 }))[0].label).toBe("posts you made");
  });
});

describe("readTiles", () => {
  it("red only for a non-zero no reply", () => {
    const { tiles, quiet } = readTiles({
      comments: 34,
      messages: 19,
      dmAccessMissing: false,
      noReply: 5,
      capped: false,
    });
    expect(tiles.map((t) => [t.value, t.label, t.tone])).toEqual([
      ["34", "comments", "plain"],
      ["19", "messages", "plain"],
      ["5", "no reply", "lost"],
    ]);
    expect(quiet).toBe(false);
  });

  it("a quiet month is all zeros, all plain", () => {
    const { tiles, quiet } = readTiles({
      comments: 0,
      messages: 0,
      dmAccessMissing: false,
      noReply: 0,
      capped: false,
    });
    expect(tiles.map((t) => t.value)).toEqual(["0", "0", "0"]);
    expect(tiles.every((t) => t.tone === "plain")).toBe(true);
    expect(quiet).toBe(true);
  });

  it("never a misleading 0 messages when Waggle can't see them", () => {
    const { tiles } = readTiles({
      comments: 3,
      messages: 0,
      dmAccessMissing: true,
      noReply: 0,
      capped: false,
    });
    expect(tiles[1].value).toBe("—");
  });
});

describe("readingHealth", () => {
  it("is ok while things change and asks work", () => {
    expect(readingHealth({ failures: 0, lastChangeAt: 0, now: 1000 })).toBe("ok");
  });

  it("is stalled after a long time with no change", () => {
    expect(readingHealth({ failures: 0, lastChangeAt: 0, now: READING_STALL_MS })).toBe("stalled");
  });

  it("is offline after asks fail in a row", () => {
    expect(readingHealth({ failures: READING_FAIL_LIMIT, lastChangeAt: 0, now: 1 })).toBe(
      "offline",
    );
  });
});

describe("writingLine", () => {
  it("counts what's written", () => {
    expect(writingLine({ done: 2, of: 5 })).toBe("Writing replies · 2 of 5");
    expect(writingLine({ done: 7, of: 5 })).toBe("Writing replies · 5 of 5");
  });
});

describe("readStateOf", () => {
  const now = new Date("2026-11-23T10:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
  it("is read once the brand has a catch-up", () => {
    expect(readStateOf({ hasCatchUp: true, account: null, now })).toBe("read");
  });
  it("is before only when the same account was read elsewhere", () => {
    expect(
      readStateOf({
        hasCatchUp: false,
        account: { pastReads: "counted", connectedAt: ago(0) },
        now,
      }),
    ).toBe("before");
  });
  it("is starting right after a connect, not read before (the catch-up is on its way)", () => {
    expect(
      readStateOf({
        hasCatchUp: false,
        account: { pastReads: "none", connectedAt: ago(5_000) },
        now,
      }),
    ).toBe("starting");
    expect(
      readStateOf({
        hasCatchUp: false,
        account: { pastReads: "none", connectedAt: ago(STARTING_READ_MS) },
        now,
      }),
    ).toBe("none");
  });
  it("a read that reads again on its own (business gone, or gave up) is starting, not before", () => {
    expect(
      readStateOf({
        hasCatchUp: false,
        account: { pastReads: "rereads", connectedAt: ago(30_000) },
        now,
      }),
    ).toBe("starting");
  });
  it("if that read never starts, it falls back to before (its button starts it now)", () => {
    expect(
      readStateOf({
        hasCatchUp: false,
        account: { pastReads: "rereads", connectedAt: ago(STARTING_READ_MS) },
        now,
      }),
    ).toBe("before");
  });
  it("is none without a readable account", () => {
    expect(readStateOf({ hasCatchUp: false, account: null, now })).toBe("none");
  });
});

describe("statAccent", () => {
  it("follows the suggested path once there is one", () => {
    const tiles = readingTiles(progress({ postsFound: 3, phase: "ready", waiting: 5 }));
    expect(statAccent(tiles, "dms")).toBe("waiting");
    expect(statAccent(tiles, "engagement")).toBe("posts");
  });
  it("puts the page's own posts in honey when they were counted", () => {
    expect(statAccent(readingTiles(progress({ postsFound: 2 })))).toBe("posts");
  });
  it("else what's waiting, once it's known", () => {
    expect(statAccent(readingTiles(progress({ postsFound: null })))).toBeNull();
    expect(
      statAccent(readingTiles(progress({ postsFound: null, phase: "ready", waiting: 3 }))),
    ).toBe("waiting");
  });
});

describe("resultsProgress (onboarding P3)", () => {
  const page = progress({ phase: "drafting", waiting: 2, messagesFound: 9 });
  const done = progress({ phase: "ready", waiting: 4, messagesFound: 12 });

  it("draws the live check's final numbers while the page's copy is from before", () => {
    expect(resultsProgress(done, page)).toBe(done);
  });

  it("takes the page's copy once it is done too (as new or newer)", () => {
    const pageDone = progress({ phase: "ready", waiting: 3 });
    expect(resultsProgress(done, pageDone)).toBe(pageDone);
  });

  it("takes the page's copy while the live check isn't done", () => {
    expect(resultsProgress(progress({ phase: "sorting" }), page)).toBe(page);
  });

  it("never mixes two reads", () => {
    expect(resultsProgress({ ...done, catchUpId: "c2" }, page)).toBe(page);
  });

  it("works with only one of them", () => {
    expect(resultsProgress(null, page)).toBe(page);
    expect(resultsProgress(done, null)).toBe(done);
    expect(resultsProgress(undefined, null)).toBeNull();
  });
});
