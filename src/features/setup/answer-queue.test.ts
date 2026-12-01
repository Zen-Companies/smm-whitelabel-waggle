import { describe, expect, it } from "vitest";
import { answeredSinceLine, closesAt, orderQueue } from "./answer-queue";
import { opensMissedFirst } from "./missed-visit";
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

  it("only the app's front doors open What's waiting first, never a deep link", () => {
    expect(opensMissedFirst("/")).toBe(true);
    expect(opensMissedFirst("/today")).toBe(true);
    expect(opensMissedFirst("/inbox")).toBe(true);
    expect(opensMissedFirst("/settings")).toBe(true);
    expect(opensMissedFirst("/inbox/items/abc")).toBe(false);
    expect(opensMissedFirst("/today?from=email")).toBe(false);
    expect(opensMissedFirst("/plan")).toBe(false);
    expect(opensMissedFirst("/catch-up")).toBe(false);
  });

  it("Facebook with no Page has its own fix (1 Dec)", () => {
    expect(connectProblem({ error: "no_facebook_pages", platform: "facebook" }, "x")).toEqual({
      kind: "facebook-no-page",
    });
    expect(connectProblem({ error: "x", error_reason: "no_pages_granted" }, "x")).toEqual({
      kind: "facebook-no-page",
    });
  });
});
