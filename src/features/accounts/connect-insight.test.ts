import { describe, expect, it } from "vitest";
import {
  CAME_BACK_MIN_MS,
  comeBackAction,
  comeBackDecision,
  NOTE_OPEN_MS,
  originScreen,
  ownerReasonSchema,
  readTapMarker,
  stuckPlatforms,
  type StuckTry,
} from "./connect-insight";

const T0 = "2026-12-08T10:00:00.000Z";
const at = (ms: number) => new Date(Date.parse(T0) + ms);
const ID = "3f6c1d1e-8a3b-4c2d-9e4f-0a1b2c3d4e5f";

describe("comeBackDecision", () => {
  const open = { startedAt: T0, outcome: null, returnedAt: null, cameBackAt: null };

  it("records the first come-back of an open try, with the time away", () => {
    expect(comeBackDecision(open, at(8000))).toEqual({ record: true, awayMs: 8000 });
  });

  it("not too soon (the page still leaving), not after the 2-hour sweep's time", () => {
    expect(comeBackDecision(open, at(CAME_BACK_MIN_MS - 1))).toEqual({ record: false });
    expect(comeBackDecision(open, at(2 * 60 * 60 * 1000))).toEqual({ record: false });
    expect(comeBackDecision(open, at(-5000))).toEqual({ record: false });
  });

  it("never twice, never on a try that came back or has an outcome", () => {
    expect(comeBackDecision({ ...open, cameBackAt: T0 }, at(8000))).toEqual({ record: false });
    expect(comeBackDecision({ ...open, returnedAt: T0 }, at(8000))).toEqual({ record: false });
    expect(comeBackDecision({ ...open, outcome: "abandoned" }, at(8000))).toEqual({
      record: false,
    });
    expect(comeBackDecision({ ...open, startedAt: "nope" }, at(8000))).toEqual({ record: false });
  });
});

describe("comeBackAction", () => {
  const marker = { platform: "instagram", at: 1_000_000 };
  const none = new URLSearchParams();

  it("reports once the page is seen again a little after the tap", () => {
    expect(comeBackAction(marker, 1_008_000, none, "visible")).toBe("report");
    expect(comeBackAction(marker, 1_008_000, none, "load")).toBe("report");
    expect(comeBackAction(null, 1_008_000, none, "load")).toBe("none");
  });

  it("waits while the page is still leaving", () => {
    expect(comeBackAction(marker, 1_000_500, none, "load")).toBe("wait");
  });

  it("forgets the tap on our own return, an error, or after 2 hours", () => {
    for (const q of ["connecting=instagram", "connected=instagram", "connect_error=x", "error=y"]) {
      expect(comeBackAction(marker, 1_008_000, new URLSearchParams(q), "load")).toBe("forget");
    }
    expect(comeBackAction(marker, 1_000_000 + 2 * 60 * 60 * 1000, none, "visible")).toBe("forget");
    expect(comeBackAction(marker, 999_000, none, "visible")).toBe("forget");
  });

  it('"Before you connect" opening with the tap is not a come-back', () => {
    const before = new URLSearchParams("before=instagram");
    expect(comeBackAction(marker, 1_003_000, before, "load")).toBe("wait");
    expect(comeBackAction(marker, 1_000_000 + NOTE_OPEN_MS, before, "load")).toBe("report");
    expect(comeBackAction(marker, 1_003_000, before, "visible")).toBe("report");
  });
});

describe("readTapMarker", () => {
  it("reads ours, refuses anything else", () => {
    expect(readTapMarker('{"platform":"tiktok","at":5}')).toEqual({ platform: "tiktok", at: 5 });
    expect(readTapMarker('{"platform":"Tik Tok","at":5}')).toBeNull();
    expect(readTapMarker("{")).toBeNull();
    expect(readTapMarker(null)).toBeNull();
  });
});

describe("ownerReasonSchema", () => {
  it("takes a reason; the note only with Something else, tidied and capped at 200", () => {
    expect(ownerReasonSchema.parse({ attemptId: ID, reason: "closed" })).toEqual({
      attemptId: ID,
      reason: "closed",
      note: null,
    });
    expect(
      ownerReasonSchema.parse({ attemptId: ID, reason: "closed", note: "ignored" }).note,
    ).toBeNull();
    expect(
      ownerReasonSchema.parse({ attemptId: ID, reason: "other", note: "  It asked\nfor a code  " })
        .note,
    ).toBe("It asked for a code");
    expect(
      ownerReasonSchema.parse({ attemptId: ID, reason: "other", note: "x".repeat(300) }).note,
    ).toHaveLength(200);
    expect(
      ownerReasonSchema.parse({ attemptId: ID, reason: "other", note: "   " }).note,
    ).toBeNull();
  });

  it("refuses an unknown reason, a bad id, or a note far too long", () => {
    expect(ownerReasonSchema.safeParse({ attemptId: ID, reason: "bored" }).success).toBe(false);
    expect(ownerReasonSchema.safeParse({ attemptId: "1", reason: "closed" }).success).toBe(false);
    expect(
      ownerReasonSchema.safeParse({ attemptId: ID, reason: "other", note: "x".repeat(401) })
        .success,
    ).toBe(false);
  });
});

describe("originScreen", () => {
  it("names where the connect started", () => {
    expect(originScreen("/connect")).toBe("setup_connect");
    expect(originScreen("/setup/connected")).toBe("next_account");
    expect(originScreen("/setup")).toBe("setup_step2");
    expect(originScreen("/settings/accounts")).toBe("settings_accounts");
    expect(originScreen("/today?x=1")).toBe("today");
    expect(originScreen("/catch-up/instagram")).toBe("catch_up_instagram");
    expect(originScreen(null)).toBeNull();
    expect(originScreen("/")).toBeNull();
  });
});

describe("stuckPlatforms", () => {
  const now = at(0);
  const day = 24 * 60 * 60 * 1000;
  const t = (over: Partial<StuckTry>): StuckTry => ({
    platform: "instagram",
    startedAt: at(-day).toISOString(),
    outcome: "abandoned",
    returnedAt: null,
    cameBackAt: null,
    ownerReason: null,
    ...over,
  });

  it("2 abandoned tries in 7 days: stuck", () => {
    const s = stuckPlatforms(
      [t({ startedAt: at(-2 * day).toISOString() }), t({ startedAt: at(-day).toISOString() })],
      now,
    );
    expect(s).toEqual([
      {
        platform: "instagram",
        tries: 2,
        cameBack: 0,
        reasons: [],
        lastStartedAt: at(-day).toISOString(),
      },
    ]);
  });

  it("came back without finishing counts, with the owner's reasons newest first", () => {
    const s = stuckPlatforms(
      [
        t({ ownerReason: "closed", startedAt: at(-3 * day).toISOString() }),
        t({
          outcome: null,
          cameBackAt: at(-60_000).toISOString(),
          ownerReason: "error",
          startedAt: at(-120_000).toISOString(),
        }),
      ],
      now,
    );
    expect(s[0]).toMatchObject({ tries: 2, cameBack: 1, reasons: ["error", "closed"] });
  });

  it("one try, an open try that never came back, or a try that came back through the return: not stuck", () => {
    expect(stuckPlatforms([t({})], now)).toEqual([]);
    expect(stuckPlatforms([t({}), t({ outcome: null })], now)).toEqual([]);
    expect(
      stuckPlatforms([t({}), t({ outcome: "failed", returnedAt: T0, cameBackAt: T0 })], now),
    ).toEqual([]);
  });

  it("a success after them, the platform connected now, or older than 7 days: not stuck", () => {
    const two = [
      t({ startedAt: at(-3 * day).toISOString() }),
      t({ startedAt: at(-2 * day).toISOString() }),
    ];
    expect(
      stuckPlatforms([...two, t({ outcome: "connected", startedAt: at(-day).toISOString() })], now),
    ).toEqual([]);
    expect(stuckPlatforms(two, now, ["instagram"])).toEqual([]);
    expect(
      stuckPlatforms(
        [
          t({ startedAt: at(-9 * day).toISOString() }),
          t({ startedAt: at(-8 * day).toISOString() }),
        ],
        now,
      ),
    ).toEqual([]);
  });

  it("only tries after the last success count, per platform, newest first", () => {
    const s = stuckPlatforms(
      [
        t({ startedAt: at(-6 * day).toISOString() }),
        t({ outcome: "connected", startedAt: at(-5 * day).toISOString() }),
        t({ startedAt: at(-4 * day).toISOString() }),
        t({ startedAt: at(-3 * day).toISOString() }),
        t({ platform: "tiktok", startedAt: at(-2 * day).toISOString() }),
        t({ platform: "tiktok", startedAt: at(-day).toISOString() }),
      ],
      now,
    );
    expect(s.map((x) => [x.platform, x.tries])).toEqual([
      ["tiktok", 2],
      ["instagram", 2],
    ]);
  });
});
