import { describe, expect, it } from "vitest";
import {
  afterFailedPost,
  FLOOD_LIMIT_PER_HOUR,
  MAX_POST_ATTEMPTS,
  planDelivery,
  rollupKey,
  shouldRollUp,
} from "./delivery";

const now = new Date("2026-12-04T12:00:00Z");
const rows = (n: number) => Array.from({ length: n }, (_, i) => `r${i + 1}`);
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

describe("planDelivery", () => {
  it("the limit is 10 an hour", () => {
    expect(FLOOD_LIMIT_PER_HOUR).toBe(10);
  });

  it("under the limit: posts everything, no roll-up", () => {
    expect(planDelivery({ queued: rows(3), sentInLastHour: 2, rollupAt: null, now })).toEqual({
      post: ["r1", "r2", "r3"],
      rollUp: [],
    });
  });

  it("exactly 10 queued: all 10 posted, no roll-up", () => {
    const plan = planDelivery({ queued: rows(10), sentInLastHour: 0, rollupAt: null, now });
    expect(plan.post).toEqual(rows(10));
    expect(plan.rollUp).toEqual([]);
  });

  it("13 queued: the 10 oldest posted, the other 3 in one roll-up", () => {
    const plan = planDelivery({ queued: rows(13), sentInLastHour: 0, rollupAt: null, now });
    expect(plan.post).toEqual(rows(10));
    expect(plan.rollUp).toEqual(["r11", "r12", "r13"]);
  });

  it("counts what already went out this hour", () => {
    const plan = planDelivery({ queued: rows(4), sentInLastHour: 8, rollupAt: null, now });
    expect(plan.post).toEqual(["r1", "r2"]);
    expect(plan.rollUp).toEqual(["r3", "r4"]);
  });

  it("limit already reached: nothing posted, the rest rolled up", () => {
    const plan = planDelivery({ queued: rows(2), sentInLastHour: 12, rollupAt: null, now });
    expect(plan).toEqual({ post: [], rollUp: ["r1", "r2"] });
  });

  it("a roll-up already sent this hour: no second roll-up, the rest wait", () => {
    const plan = planDelivery({
      queued: rows(13),
      sentInLastHour: 0,
      rollupAt: minutesAgo(59),
      now,
    });
    expect(plan.post).toEqual(rows(10));
    expect(plan.rollUp).toEqual([]);
  });

  it("a roll-up over an hour ago doesn't block a new one", () => {
    const plan = planDelivery({ queued: rows(11), sentInLastHour: 0, rollupAt: minutesAgo(60), now });
    expect(plan.rollUp).toEqual(["r11"]);
  });

  it("nothing queued: nothing to do", () => {
    expect(planDelivery({ queued: [], sentInLastHour: 10, rollupAt: null, now })).toEqual({
      post: [],
      rollUp: [],
    });
  });
});

describe("shouldRollUp", () => {
  it("rolls up whatever is left, even when some posts failed this run", () => {
    // Failures are not an input: a failing post never blocks the roll-up.
    expect(shouldRollUp({ rollUpCount: 3, stoppedEarly: false })).toBe(true);
  });

  it("not when the run stopped early (out of time)", () => {
    expect(shouldRollUp({ rollUpCount: 3, stoppedEarly: true })).toBe(false);
  });

  it("not when nothing is left for it", () => {
    expect(shouldRollUp({ rollUpCount: 0, stoppedEarly: false })).toBe(false);
  });
});

describe("rollupKey", () => {
  it("is the same all hour and changes with the hour", () => {
    expect(rollupKey(new Date("2026-12-04T12:00:00Z"))).toBe("funnel-rollup:2026-12-04T12");
    expect(rollupKey(new Date("2026-12-04T12:59:59Z"))).toBe("funnel-rollup:2026-12-04T12");
    expect(rollupKey(new Date("2026-12-04T13:00:00Z"))).toBe("funnel-rollup:2026-12-04T13");
  });
});

describe("afterFailedPost", () => {
  it("stays queued for the first 4 failures", () => {
    expect(MAX_POST_ATTEMPTS).toBe(5);
    expect(afterFailedPost(0)).toEqual({ attempts: 1, status: "queued" });
    expect(afterFailedPost(3)).toEqual({ attempts: 4, status: "queued" });
  });

  it("the 5th failure stops the retries", () => {
    expect(afterFailedPost(4)).toEqual({ attempts: 5, status: "failed" });
  });
});
