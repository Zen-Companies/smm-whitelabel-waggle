import type Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";
import { endTrialFailure, endTrialNow } from "./end-trial";

// Board C: "Start Solo now · $49" ends the free month and charges now. Mocked Stripe only.

function fakeStripe(opts: { status?: string; update?: () => Promise<unknown> }) {
  const retrieve = vi.fn(async () => ({ id: "sub_1", status: opts.status ?? "trialing" }));
  const update = vi.fn(
    opts.update ?? (async () => ({ id: "sub_1", status: "active", trial_end: 1_800_000_000 })),
  );
  return {
    stripe: { subscriptions: { retrieve, update } } as unknown as {
      subscriptions: Pick<Stripe["subscriptions"], "retrieve" | "update">;
    },
    retrieve,
    update,
  };
}

describe("endTrialNow", () => {
  it("ends the trial now and charges on the existing subscription, once per key", async () => {
    const f = fakeStripe({});
    const r = await endTrialNow(f.stripe, "sub_1", "end-trial:org:nonce");
    expect(r.ok).toBe(true);
    expect(f.update).toHaveBeenCalledWith(
      "sub_1",
      {
        trial_end: "now",
        payment_behavior: "error_if_incomplete",
        proration_behavior: "always_invoice",
      },
      { idempotencyKey: "end-trial:org:nonce" },
    );
  });

  it("does nothing when the subscription isn't in its free month any more", async () => {
    const f = fakeStripe({ status: "active" });
    expect(await endTrialNow(f.stripe, "sub_1", "k")).toEqual({
      ok: false,
      reason: "not_trialing",
    });
    expect(f.update).not.toHaveBeenCalled();
  });

  it("a declined card leaves the free month as it was and says declined", async () => {
    const f = fakeStripe({
      update: async () => {
        throw Object.assign(new Error("Your card was declined."), {
          type: "StripeCardError",
          code: "card_declined",
          statusCode: 402,
        });
      },
    });
    expect(await endTrialNow(f.stripe, "sub_1", "k")).toEqual({ ok: false, reason: "declined" });
  });

  it("a bank asking the owner to confirm is not a decline", async () => {
    const f = fakeStripe({
      update: async () => {
        throw Object.assign(new Error("needs auth"), {
          code: "subscription_payment_intent_requires_action",
          statusCode: 402,
        });
      },
    });
    expect(await endTrialNow(f.stripe, "sub_1", "k")).toEqual({
      ok: false,
      reason: "needs_action",
    });
  });

  it("Stripe down, or an answer that isn't paid, is 'unavailable'", async () => {
    const down = fakeStripe({
      update: async () => {
        throw Object.assign(new Error("boom"), { type: "StripeAPIError", statusCode: 500 });
      },
    });
    expect(await endTrialNow(down.stripe, "sub_1", "k")).toEqual({
      ok: false,
      reason: "unavailable",
    });
    const odd = fakeStripe({ update: async () => ({ id: "sub_1", status: "incomplete" }) });
    expect(await endTrialNow(odd.stripe, "sub_1", "k")).toEqual({
      ok: false,
      reason: "unavailable",
    });
  });

  it("classifies errors", () => {
    expect(endTrialFailure({ code: "insufficient_funds" })).toBe("declined");
    expect(endTrialFailure({ code: "authentication_required" })).toBe("needs_action");
    expect(endTrialFailure(null)).toBe("unavailable");
  });
});
