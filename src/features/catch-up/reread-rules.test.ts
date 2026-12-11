import { describe, expect, it } from "vitest";
import {
  gaveUp,
  pastReadsCount,
  readWhere,
  readWhereLine,
  rereadDecision,
  shortDate,
  type PastRead,
} from "./reread-rules";

const now = new Date("2026-12-04T12:00:00Z");
const read = (over: Partial<PastRead> = {}): PastRead => ({
  id: "r1",
  createdAt: "2026-11-24T09:00:00Z",
  reread: false,
  stage: "done",
  attempts: 0,
  businessGone: false,
  ...over,
});

describe("read the last 30 days again (onboarding fix 6)", () => {
  it("a never-read account is an ordinary first read", () => {
    expect(rereadDecision([], now)).toEqual({ kind: "first" });
  });

  it("the owner may read again, even 10 days after the first read", () => {
    expect(rereadDecision([read()], now)).toEqual({ kind: "allowed", latestId: "r1" });
  });

  it("once every 30 days: after a read again, the date it's allowed next", () => {
    const again = read({ id: "r2", createdAt: "2026-12-04T08:00:00Z", reread: true });
    expect(rereadDecision([read(), again], now)).toEqual({
      kind: "wait",
      latestId: "r2",
      until: "2027-01-03T08:00:00.000Z",
    });
    expect(rereadDecision([read(), again], new Date("2027-01-03T08:00:00Z"))).toEqual({
      kind: "allowed",
      latestId: "r2",
    });
  });

  it("reads again on its own when the earlier read gave up", () => {
    expect(rereadDecision([read({ attempts: 5 })], now)).toEqual({ kind: "auto", latestId: "r1" });
    // Even right after a read again that gave up.
    const failedAgain = read({
      id: "r2",
      createdAt: "2026-12-03T00:00:00Z",
      reread: true,
      attempts: 5,
    });
    expect(rereadDecision([read(), failedAgain], now).kind).toBe("auto");
  });

  it("reads again on its own when the earlier read's business was deleted", () => {
    expect(rereadDecision([read({ businessGone: true })], now).kind).toBe("auto");
  });

  it("a read still running hasn't given up", () => {
    expect(gaveUp({ stage: "dms", attempts: 5 })).toBe(false);
    expect(gaveUp({ stage: "done", attempts: 4 })).toBe(false);
    expect(gaveUp({ stage: "done", attempts: 5 })).toBe(true);
  });
});

describe("pastReadsCount: what counts as read before for setup (11 Dec)", () => {
  it("never read: none", () => {
    expect(pastReadsCount([], now)).toBe("none");
  });

  it("the latest read's business is gone: it reads again on its own, so not read before", () => {
    // The 11 Dec case: two deleted businesses had read it, then a new signup connected it.
    const older = read({ id: "r1", businessGone: true });
    const latest = read({ id: "r2", createdAt: "2026-12-07T09:00:00Z", businessGone: true });
    expect(pastReadsCount([older, latest], now)).toBe("rereads");
  });

  it("the latest read gave up: not read before", () => {
    expect(pastReadsCount([read({ attempts: 5 })], now)).toBe("rereads");
  });

  it("a live business elsewhere read it: read before (allowed or wait)", () => {
    expect(pastReadsCount([read()], now)).toBe("counted");
    const again = read({ id: "r2", createdAt: "2026-12-04T08:00:00Z", reread: true });
    expect(pastReadsCount([read(), again], now)).toBe("counted");
  });

  it("only the latest read decides: a live read after a gone one counts", () => {
    const gone = read({ id: "r1", businessGone: true });
    const live = read({ id: "r2", createdAt: "2026-12-01T09:00:00Z" });
    expect(pastReadsCount([gone, live], now)).toBe("counted");
  });
});

describe("where it was read", () => {
  const viewer = { tenantId: "t1", organizationId: "o1" };
  it("names a business of the owner's own organization", () => {
    expect(
      readWhere({ tenantId: "t2", organizationId: "o1", businessName: "FREEDOM10" }, viewer),
    ).toBe("in FREEDOM10");
  });
  it("never names another organization's business", () => {
    expect(
      readWhere({ tenantId: "t3", organizationId: "o2", businessName: "Secret Co" }, viewer),
    ).toBe("in another Waggle account");
    expect(readWhere({ tenantId: "t3", organizationId: null, businessName: "X" }, viewer)).toBe(
      "in another Waggle account",
    );
  });
  it("says here for this business", () => {
    expect(readWhere({ tenantId: "t1", organizationId: "o1", businessName: "Me" }, viewer)).toBe(
      "here",
    );
  });
  it("makes the board's line", () => {
    expect(
      readWhereLine({
        who: "@sunnysidebakes",
        where: "in FREEDOM10",
        at: "2026-11-24T09:00:00Z",
        reread: false,
      }),
    ).toBe("@sunnysidebakes was read in FREEDOM10 on 24 Nov.");
    expect(
      readWhereLine({ who: "@s", where: "here", at: "2026-12-04T09:00:00Z", reread: true }),
    ).toBe("@s was read again here on 4 Dec.");
    expect(shortDate("2027-01-03T08:00:00.000Z")).toBe("3 Jan");
  });
});
