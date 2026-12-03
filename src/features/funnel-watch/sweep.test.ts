import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { captureException, sendDailySummary } = vi.hoisted(() => ({
  captureException: vi.fn(),
  sendDailySummary: vi.fn(),
}));
vi.mock("@sentry/nextjs", () => ({ captureException, captureMessage: vi.fn() }));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("./summary", () => ({ sendDailySummary }));
vi.mock("./offer", () => ({ checkOfferDrift: vi.fn(async () => "skipped") }));
vi.mock("./facts", () => ({ loadOwnerFacts: vi.fn(async () => []) }));

import type { RoamClient } from "@/lib/roam";
import type { ServiceClient } from "@/lib/supabase/service";
import { SUMMARY_MIN_REMAINING_MS, sweepFunnelAlerts, type FunnelSweepDeps } from "./sweep";

// Funnel drop-off alerts (4 Dec): how the minute job calls Jason's daily summary. The summary's
// own logic is in summary.test.ts; the reads and writes against real tables are in tests/integration.

/** A db where started_at is set and the outbox is empty, so the sweep reaches the summary step. */
function fakeDb(): ServiceClient {
  const chain: Record<string, unknown> = {};
  const self = () => chain;
  for (const m of ["select", "eq", "order", "limit", "gte", "in"]) chain[m] = self;
  chain.maybeSingle = async () => ({
    data: { value: { at: "2026-12-01T00:00:00.000Z" } },
    error: null,
  });
  chain.then = (resolve: (v: unknown) => void) => resolve({ data: [], count: 0, error: null });
  return { from: () => chain } as unknown as ServiceClient;
}

const roam: RoamClient = { post: vi.fn() };
const deps = (over: Partial<FunnelSweepDeps> = {}): FunnelSweepDeps => ({
  db: fakeDb(),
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

  it("is skipped when the minute job is nearly out of time", async () => {
    const result = await sweepFunnelAlerts(
      deps({ jasonUserId: "U-jason", remainingMs: () => SUMMARY_MIN_REMAINING_MS - 1 }),
    );
    expect(sendDailySummary).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty("summary");
  });

  it("runs with enough time left", async () => {
    sendDailySummary.mockResolvedValue("not_due");
    const result = await sweepFunnelAlerts(
      deps({ jasonUserId: "U-jason", remainingMs: () => SUMMARY_MIN_REMAINING_MS }),
    );
    expect(result.summary).toBe("not_due");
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
