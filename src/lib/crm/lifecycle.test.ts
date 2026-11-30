import { describe, expect, it } from "vitest";
import { cancelUndoneKey, lifecycleEvents, type BillState } from "./lifecycle";

const bill = (status: string, plan = "business", cancel = false): BillState => ({
  status,
  plan,
  cancel_at_period_end: cancel,
});
const names = (b: BillState | null, a: BillState, paid = false) =>
  lifecycleEvents(b, a, paid).map((e) => e.event);

describe("lifecycleEvents", () => {
  it("a new subscription with a trial starts the trial", () => {
    expect(names(null, bill("trialing"))).toEqual(["trial_started"]);
    expect(names(bill("canceled"), bill("trialing"))).toEqual(["trial_started"]);
    expect(names(bill("trialing"), bill("trialing"))).toEqual([]);
  });

  it("the first payment converts, with or without a trial", () => {
    expect(names(bill("trialing"), bill("active"))).toEqual(["trial_converted"]);
    expect(names(null, bill("active"))).toEqual(["trial_converted"]);
    expect(names(bill("active"), bill("active"))).toEqual([]);
  });

  it("a failed payment, then its recovery", () => {
    expect(names(bill("active"), bill("past_due"))).toEqual(["payment_failed"]);
    expect(names(bill("trialing"), bill("past_due"))).toEqual(["payment_failed"]);
    expect(names(bill("past_due"), bill("active"), true)).toEqual(["payment_recovered"]);
    // The first payment failed at the trial's end, then went through: that's the conversion too.
    expect(names(bill("past_due"), bill("active"), false)).toEqual([
      "trial_converted",
      "payment_recovered",
    ]);
  });

  it("a plan change says the plan before", () => {
    expect(lifecycleEvents(bill("active", "solo"), bill("active", "team"), true)).toEqual([
      { event: "plan_changed", details: { from_plan: "solo" } },
    ]);
  });

  it("canceling during the trial vs after paying (sent when the owner asks)", () => {
    expect(lifecycleEvents(bill("trialing"), bill("trialing", "business", true), false)).toEqual([
      { event: "canceled", details: { after_paying: false } },
    ]);
    expect(lifecycleEvents(bill("active"), bill("active", "business", true), true)).toEqual([
      { event: "canceled", details: { after_paying: true } },
    ]);
    // It then ends at the period's end: nothing more.
    expect(names(bill("trialing", "business", true), bill("canceled", "business", true))).toEqual(
      [],
    );
  });

  it("ending without a cancel request: never paid = trial expired, paid = canceled", () => {
    expect(names(bill("trialing"), bill("canceled"), false)).toEqual(["trial_expired"]);
    expect(names(bill("past_due"), bill("canceled"), false)).toEqual(["trial_expired"]);
    expect(lifecycleEvents(bill("past_due"), bill("canceled"), true)).toEqual([
      { event: "canceled", details: { after_paying: true } },
    ]);
  });

  it("keeping the plan before a pending cancel ends is cancel_undone (30 Nov)", () => {
    expect(names(bill("active", "business", true), bill("active"))).toEqual(["cancel_undone"]);
    expect(names(bill("trialing", "solo", true), bill("trialing", "solo"))).toEqual([
      "cancel_undone",
    ]);
    // Kept while changing plan (Choose a plan in the app): both.
    expect(names(bill("active", "solo", true), bill("active", "business"))).toEqual([
      "plan_changed",
      "cancel_undone",
    ]);
    // Not an undo: it ended, it was never pending, or it's still pending.
    expect(names(bill("active", "business", true), bill("canceled"))).toEqual([]);
    expect(names(bill("active"), bill("active"))).toEqual([]);
    expect(names(bill("active", "business", true), bill("active", "business", true))).toEqual([]);
    expect(names(null, bill("active"))).toEqual(["trial_converted"]);
  });
});

describe("cancelUndoneKey", () => {
  it("is the same for the app and the webhook, and new for each cancel", () => {
    const before = { stripe_subscription_id: "sub_1", stripe_event_at: "2026-11-30T10:00:00.000Z" };
    expect(cancelUndoneKey(before)).toBe("cancel_undone:sub_1:2026-11-30T10:00:00.000Z");
    expect(cancelUndoneKey({ ...before, stripe_event_at: "2026-12-02T09:00:00.000Z" })).not.toBe(
      cancelUndoneKey(before),
    );
  });
});
