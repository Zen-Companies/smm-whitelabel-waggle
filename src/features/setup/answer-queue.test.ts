import { describe, expect, it } from "vitest";
import { answeredSinceLine, closesAt, namesLine, orderQueue, returnLook } from "./answer-queue";
import { freeGate } from "./missed-visit";
import { connectProblem } from "./first-connect";

const NOW = new Date("2026-12-01T12:00:00Z");
const item = (kind: string, receivedAt: string, closes: string | null) => ({
  kind,
  receivedAt,
  closesAt: closes,
});

describe("answering what's waiting (Free flow, 1 Dec)", () => {
  it("a DM closes 24 h after the customer's last message; comments never", () => {
    expect(
      closesAt({
        kind: "dm",
        received_at: "2026-12-01T00:00:00Z",
        last_customer_at: "2026-12-01T06:00:00Z",
      }),
    ).toBe("2026-12-02T06:00:00.000Z");
    expect(
      closesAt({ kind: "dm", received_at: "2026-12-01T00:00:00Z", last_customer_at: null }),
    ).toBe("2026-12-02T00:00:00.000Z");
    expect(
      closesAt({ kind: "comment", received_at: "2026-12-01T00:00:00Z", last_customer_at: null }),
    ).toBeNull();
  });

  it("DMs closing soonest first, then comments newest first; closed DMs are left out", () => {
    const q = orderQueue(
      [
        item("comment", "2026-11-30T10:00:00Z", null),
        item("dm", "2026-12-01T10:00:00Z", "2026-12-02T10:00:00Z"),
        item("dm", "2026-11-30T20:00:00Z", "2026-12-01T20:00:00Z"),
        item("comment", "2026-12-01T09:00:00Z", null),
        item("dm", "2026-11-29T08:00:00Z", "2026-11-30T08:00:00Z"),
      ],
      NOW,
    );
    expect(q.map((i) => `${i.kind}@${i.receivedAt.slice(5, 13)}`)).toEqual([
      "dm@11-30T20",
      "dm@12-01T10",
      "comment@12-01T09",
      "comment@11-30T10",
    ]);
  });

  it("since your last visit: names, then +N", () => {
    const a = (author: string) => ({ author, text: "x", sentAt: "2026-12-01T10:00:00Z" });
    expect(answeredSinceLine({ answered: [], answeredCount: 0 })).toBeNull();
    expect(answeredSinceLine({ answered: [a("Tom Becker")], answeredCount: 1 })).toBe(
      "Since your last visit Waggle answered 1 person: Tom",
    );
    expect(
      answeredSinceLine({
        answered: [a("Tom Becker"), a("Bea Santos"), a("Carlo"), a("Ana")],
        answeredCount: 4,
      }),
    ).toBe("Since your last visit Waggle answered 4 people: Tom, Bea, Carlo +1");
  });

  it("no dashboard for Free: every app page goes to What's waiting, every time (2 Dec)", () => {
    expect(freeGate("/")).toBe("/catch-up");
    expect(freeGate("/today")).toBe("/catch-up");
    expect(freeGate("/inbox/items/abc")).toBe("/catch-up");
    expect(freeGate("/today?from=email")).toBe("/catch-up");
    expect(freeGate("/settings/team")).toBe("/catch-up");
    expect(freeGate("/plan")).toBe("/connect-more");
    expect(freeGate("/plan?start=solo")).toBe("/connect-more?start=solo");
    expect(freeGate("/settings/account")).toBeNull();
    // Staff pages always open: the staff member's own organization may be on Free (3 Dec).
    expect(freeGate("/admin")).toBeNull();
    expect(freeGate("/admin/plans")).toBeNull();
    expect(freeGate("/administrator")).toBe("/catch-up");
  });

  it("with the switch on (combined part 4), Free owners use the app; only Your plan moves", () => {
    const on = { freeApp: true };
    expect(freeGate("/", on)).toBeNull();
    expect(freeGate("/today", on)).toBeNull();
    expect(freeGate("/inbox/items/abc", on)).toBeNull();
    expect(freeGate("/posts", on)).toBeNull();
    expect(freeGate("/insights", on)).toBeNull();
    expect(freeGate("/teach/lab", on)).toBeNull();
    expect(freeGate("/settings/team", on)).toBeNull();
    expect(freeGate("/admin", on)).toBeNull();
    expect(freeGate("/plan", on)).toBe("/connect-more");
    expect(freeGate("/plan?start=solo", on)).toBe("/connect-more?start=solo");
    // Off: exactly as before.
    expect(freeGate("/today", { freeApp: false })).toBe("/catch-up");
  });

  it("coming back: all caught up, the same sitting, or While you were away", () => {
    const now = new Date("2026-12-02T12:00:00Z");
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
    const none = { closeToday: 0, commentsOpen: 0, lockedSince: 0 };
    expect(returnLook(none, hoursAgo(30), now)).toBe("caught_up");
    expect(returnLook({ ...none, commentsOpen: 2 }, hoursAgo(1), now)).toBe("same_day");
    expect(returnLook({ ...none, lockedSince: 1 }, hoursAgo(30), now)).toBe("away");
    expect(namesLine(["Tom", "Bea", "Carlo"], 3)).toBe("Tom, Bea, +1");
    expect(namesLine(["Tom"], 1)).toBe("Tom");
  });

  it("Facebook with no Page has its own fix (1 Dec)", () => {
    expect(connectProblem({ error: "no_facebook_pages", platform: "facebook" }, "x")).toEqual({
      kind: "facebook-no-page",
      why: "unknown",
    });
    expect(connectProblem({ error: "x", error_reason: "no_pages_granted" }, "x")).toEqual({
      kind: "facebook-no-page",
      why: "unknown",
    });
  });
});
