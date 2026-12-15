import { describe, expect, it } from "vitest";
import { joinsATeam, nudgeReason } from "./connect-nudge";

// connect_nudge (board "Connect friction", approved 15 Dec): why a new owner left without
// connecting, once an hour has passed; "wait" while it's too early or a try is still open.
const signedUpAt = new Date("2026-12-15T10:00:00Z");
const at = (m: number) => new Date(signedUpAt.getTime() + m * 60_000);
const tried = (outcome: string | null) => ({ outcome, startedAt: at(5) });

describe("nudgeReason", () => {
  it("nothing to nudge once anything connected", () => {
    expect(
      nudgeReason({ signedUpAt, now: at(90), latestTry: null, everConnected: true }),
    ).toBeNull();
  });
  it("waits for the first hour", () => {
    expect(nudgeReason({ signedUpAt, now: at(59), latestTry: null, everConnected: false })).toBe(
      "wait",
    );
  });
  it("never tried after an hour", () => {
    expect(nudgeReason({ signedUpAt, now: at(60), latestTry: null, everConnected: false })).toBe(
      "never_tried",
    );
  });
  it("a failed try", () => {
    expect(
      nudgeReason({ signedUpAt, now: at(90), latestTry: tried("failed"), everConnected: false }),
    ).toBe("failed");
  });
  it("an abandoned try, or one back without an account", () => {
    for (const o of ["abandoned", "returned_without_account"]) {
      expect(
        nudgeReason({ signedUpAt, now: at(90), latestTry: tried(o), everConnected: false }),
      ).toBe("abandoned");
    }
  });
  it("waits while a try is still open", () => {
    expect(
      nudgeReason({ signedUpAt, now: at(90), latestTry: tried(null), everConnected: false }),
    ).toBe("wait");
  });
  it("a connected try: nothing", () => {
    expect(
      nudgeReason({ signedUpAt, now: at(90), latestTry: tried("connected"), everConnected: false }),
    ).toBeNull();
  });
});

describe("joinsATeam (review fix, 15 Dec)", () => {
  it("someone invited to a team, accepted or not, with no business of their own", () => {
    expect(joinsATeam({ ownsBusiness: false, acceptedInvites: 1, pendingInvites: 0 })).toBe(true);
    expect(joinsATeam({ ownsBusiness: false, acceptedInvites: 0, pendingInvites: 1 })).toBe(true);
  });
  it("an owner of their own business is never a joiner here", () => {
    expect(joinsATeam({ ownsBusiness: true, acceptedInvites: 1, pendingInvites: 1 })).toBe(false);
  });
  it("no business and no invite: a new owner", () => {
    expect(joinsATeam({ ownsBusiness: false, acceptedInvites: 0, pendingInvites: 0 })).toBe(false);
  });
});
