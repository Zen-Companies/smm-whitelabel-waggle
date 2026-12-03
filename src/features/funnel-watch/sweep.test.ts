import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { captureException, sendDailySummary, loadOwnerFacts } = vi.hoisted(() => ({
  captureException: vi.fn(),
  sendDailySummary: vi.fn(),
  loadOwnerFacts: vi.fn(async () => []),
}));
vi.mock("@sentry/nextjs", () => ({ captureException, captureMessage: vi.fn() }));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("./summary", () => ({ sendDailySummary }));
vi.mock("./offer", () => ({ checkOfferDrift: vi.fn(async () => "skipped") }));
vi.mock("./facts", () => ({ loadOwnerFacts }));

import type { RoamClient } from "@/lib/roam";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  FACTS_WINDOW_MS,
  factsSince,
  missedSince,
  POST_MIN_REMAINING_MS,
  SUMMARY_MIN_REMAINING_MS,
  SWEEP_MIN_REMAINING_MS,
  sweepFunnelAlerts,
  type FunnelSweepDeps,
} from "./sweep";

// Funnel drop-off alerts (4 Dec): how the minute job calls the sweep: its time guards, the
// circuit breaker and Jason's daily summary. The summary's own logic is in summary.test.ts; the
// reads and writes against real tables are in tests/integration.

interface FakeDb {
  db: ServiceClient;
  /** Every `.from()` call, in order. */
  tables: string[];
  /** Payloads of updates to funnel_alerts. */
  updates: unknown[];
}

/**
 * A db where started_at is set and the outbox holds `queued` (empty by default), so the sweep
 * reaches delivery and the summary step.
 */
function fakeDb(
  queued: { id: string; kind: string; payload: unknown; attempts: number }[] = [],
): FakeDb {
  const tables: string[] = [];
  const updates: unknown[] = [];
  const db = {
    from(table: string) {
      tables.push(table);
      const chain: Record<string, unknown> = {};
      const self = () => chain;
      for (const m of ["select", "eq", "order", "limit", "gte", "in", "upsert"]) chain[m] = self;
      chain.update = (v: unknown) => {
        if (table === "funnel_alerts") updates.push(v);
        return chain;
      };
      chain.maybeSingle = async () => ({
        data: { value: { at: "2026-12-01T00:00:00.000Z" } },
        error: null,
      });
      chain.then = (resolve: (v: unknown) => void) =>
        resolve({ data: table === "funnel_alerts" ? queued : [], count: 0, error: null });
      return chain;
    },
  } as unknown as ServiceClient;
  return { db, tables, updates };
}

const queuedRows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `row-${i}`,
    kind: "never_connected",
    payload: { text: `alert ${i}` },
    attempts: 0,
  }));

const roam: RoamClient = { post: vi.fn() };
const deps = (over: Partial<FunnelSweepDeps> = {}): FunnelSweepDeps => ({
  db: fakeDb().db,
  roam,
  target: { userIds: ["U-team"] },
  appUrl: "https://app.test",
  now: new Date("2026-12-03T14:00:00Z"),
  shouldContinue: () => true,
  ...over,
});

beforeEach(() => {
  sendDailySummary.mockReset();
  captureException.mockReset();
  loadOwnerFacts.mockClear();
  vi.mocked(roam.post).mockReset();
});

describe("sweepFunnelAlerts: daily summary", () => {
  it("is called once with Jason's id and the sweep's clock, and its result is surfaced", async () => {
    sendDailySummary.mockResolvedValue("sent");
    const now = new Date("2026-12-03T14:00:00Z");

    const result = await sweepFunnelAlerts(deps({ jasonUserId: "U-jason", now }));

    expect(sendDailySummary).toHaveBeenCalledTimes(1);
    expect(sendDailySummary).toHaveBeenCalledWith(
      expect.objectContaining({ jasonUserId: "U-jason", roam, now }),
    );
    expect(result.summary).toBe("sent");
  });

  it("is skipped without a Jason id", async () => {
    const result = await sweepFunnelAlerts(deps());
    expect(sendDailySummary).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty("summary");
  });

  it("is skipped when alerts are off", async () => {
    const result = await sweepFunnelAlerts(deps({ roam: null, jasonUserId: "U-jason" }));
    expect(sendDailySummary).not.toHaveBeenCalled();
    expect(result).toMatchObject({ off: true });
  });

  it("is skipped when detection left too little time for the summary", async () => {
    let left = 30_000;
    loadOwnerFacts.mockImplementationOnce(async () => {
      left = SUMMARY_MIN_REMAINING_MS - 1;
      return [];
    });
    const result = await sweepFunnelAlerts(
      deps({ jasonUserId: "U-jason", remainingMs: () => left }),
    );
    expect(loadOwnerFacts).toHaveBeenCalledTimes(1);
    expect(sendDailySummary).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty("summary");
  });

  it("runs with enough time left", async () => {
    sendDailySummary.mockResolvedValue("not_due");
    const result = await sweepFunnelAlerts(
      deps({ jasonUserId: "U-jason", remainingMs: () => SWEEP_MIN_REMAINING_MS }),
    );
    expect(SWEEP_MIN_REMAINING_MS).toBeGreaterThanOrEqual(SUMMARY_MIN_REMAINING_MS);
    expect(result.summary).toBe("not_due");
  });

  it("is not attempted after a failed alert post this run", async () => {
    vi.mocked(roam.post).mockRejectedValue(new Error("Roam chat.post failed: HTTP 503"));
    const result = await sweepFunnelAlerts(
      deps({ db: fakeDb(queuedRows(1)).db, jasonUserId: "U-jason" }),
    );
    expect(result).toMatchObject({ failed: 1 });
    expect(sendDailySummary).not.toHaveBeenCalled();
  });

  it("a thrown error is caught and reported: the sweep still returns", async () => {
    const boom = new Error("db down");
    sendDailySummary.mockRejectedValue(boom);

    const result = await sweepFunnelAlerts(deps({ jasonUserId: "U-jason" }));

    expect(result).toMatchObject({ queued: 0, sent: 0, summary: "failed" });
    expect(captureException).toHaveBeenCalledWith(boom);
  });

  it("surfaces a failed post", async () => {
    sendDailySummary.mockResolvedValue("failed");
    const result = await sweepFunnelAlerts(deps({ jasonUserId: "U-jason" }));
    expect(result.summary).toBe("failed");
  });
});

describe("sweepFunnelAlerts: time guards", () => {
  it("skips the whole sweep under 20 s: no reads, no detection, no posts", async () => {
    const fake = fakeDb(queuedRows(3));
    const result = await sweepFunnelAlerts(
      deps({
        db: fake.db,
        jasonUserId: "U-jason",
        remainingMs: () => SWEEP_MIN_REMAINING_MS - 1,
      }),
    );
    expect(result).toEqual({ queued: 0, sent: 0, rolledUp: 0, failed: 0, skipped: "no_time" });
    expect(fake.tables).toEqual([]);
    expect(loadOwnerFacts).not.toHaveBeenCalled();
    expect(roam.post).not.toHaveBeenCalled();
    expect(sendDailySummary).not.toHaveBeenCalled();
  });

  it("runs at exactly 20 s", async () => {
    const result = await sweepFunnelAlerts(deps({ remainingMs: () => SWEEP_MIN_REMAINING_MS }));
    expect(result).not.toHaveProperty("skipped");
    expect(loadOwnerFacts).toHaveBeenCalledTimes(1);
  });

  it("checks the time again right before detection", async () => {
    let left = 30_000;
    const fake = fakeDb();
    // Reading started_at takes the run under 20 s.
    const from = fake.db.from.bind(fake.db);
    (fake.db as unknown as { from: (t: string) => unknown }).from = (t: string) => {
      left = SWEEP_MIN_REMAINING_MS - 1;
      return from(t as never);
    };
    const result = await sweepFunnelAlerts(deps({ db: fake.db, remainingMs: () => left }));
    expect(result).toMatchObject({ skipped: "no_time" });
    expect(loadOwnerFacts).not.toHaveBeenCalled();
  });

  it("stops posting after the first failed post; the rest stay queued untouched", async () => {
    vi.mocked(roam.post).mockRejectedValue(new Error("Roam chat.post failed: HTTP 503"));
    const fake = fakeDb(queuedRows(3));

    const result = await sweepFunnelAlerts(deps({ db: fake.db }));

    expect(roam.post).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ sent: 0, failed: 1, rolledUp: 0 });
    // Only the failed row's attempt is recorded; rows 2 and 3 are not touched.
    expect(fake.updates).toHaveLength(1);
    expect(fake.updates[0]).toMatchObject({
      attempts: 1,
      last_error: expect.stringContaining("503"),
    });
  });

  it("posts nothing once less than a post's timeout plus margin is left", async () => {
    let left = 30_000;
    vi.mocked(roam.post).mockImplementation(async () => {
      left = POST_MIN_REMAINING_MS - 1;
    });
    const fake = fakeDb(queuedRows(3));

    const result = await sweepFunnelAlerts(deps({ db: fake.db, remainingMs: () => left }));

    expect(roam.post).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ sent: 1, failed: 0, rolledUp: 0 });
  });

  it("posts nothing when the run reaches delivery with too little time", async () => {
    let left = 30_000;
    loadOwnerFacts.mockImplementationOnce(async () => {
      left = POST_MIN_REMAINING_MS - 1;
      return [];
    });
    const result = await sweepFunnelAlerts(
      deps({ db: fakeDb(queuedRows(2)).db, remainingMs: () => left }),
    );
    expect(roam.post).not.toHaveBeenCalled();
    expect(result).toMatchObject({ sent: 0, failed: 0 });
  });

  it("loads facts over the capped window", async () => {
    const now = new Date("2026-12-03T14:00:00Z");
    await sweepFunnelAlerts(deps({ now }));
    const startedAt = new Date("2026-12-01T00:00:00.000Z");
    expect(loadOwnerFacts).toHaveBeenCalledWith(expect.anything(), {
      since: factsSince(startedAt, now),
      missedSince: missedSince(startedAt, now),
    });
  });
});

describe("factsSince / missedSince", () => {
  const DAY = 24 * 60 * 60_000;
  const startedAt = new Date("2026-12-01T00:00:00.000Z");

  it("a young watcher reads from a day before it started", () => {
    const now = new Date(startedAt.getTime() + 10 * DAY);
    expect(factsSince(startedAt, now)).toEqual(new Date(startedAt.getTime() - DAY));
  });

  it("never reaches back more than 45 days, however old the watcher is", () => {
    const now = new Date(startedAt.getTime() + 200 * DAY);
    expect(FACTS_WINDOW_MS).toBe(45 * DAY);
    expect(factsSince(startedAt, now)).toEqual(new Date(now.getTime() - 45 * DAY));
  });

  it("counts missed messages from the start, then only for the last 2 days of scans", () => {
    expect(missedSince(startedAt, new Date(startedAt.getTime() + DAY))).toEqual(startedAt);
    const now = new Date(startedAt.getTime() + 30 * DAY);
    expect(missedSince(startedAt, now)).toEqual(new Date(now.getTime() - 2 * DAY));
  });
});
