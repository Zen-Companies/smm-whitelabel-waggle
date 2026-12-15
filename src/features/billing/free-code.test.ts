import { describe, expect, it } from "vitest";
import type Stripe from "stripe";
import { codeMakesPlanFree, isFreeCodeSubscription } from "./free-code";

// A 100% promotion code that never ends (TestFi, owner 16 Dec): checkout without a card.
const now = new Date("2026-12-16T12:00:00Z");
const code = (over: Partial<Stripe.PromotionCode> = {}, coupon: Partial<Stripe.Coupon> = {}) =>
  ({
    id: "promo_1",
    active: true,
    customer: null,
    expires_at: null,
    max_redemptions: null,
    times_redeemed: 0,
    restrictions: { first_time_transaction: false, minimum_amount: null },
    promotion: {
      type: "coupon",
      coupon: { id: "c1", percent_off: 100, duration: "forever", valid: true, ...coupon },
    },
    ...over,
  }) as unknown as Stripe.PromotionCode;

describe("codeMakesPlanFree", () => {
  it("a 100% code that never ends makes the plan free", () => {
    expect(codeMakesPlanFree(code(), { productId: "prod_solo", customerId: "cus_1", now })).toBe(
      true,
    );
  });
  it("anything less than 100%, or not forever, keeps the card", () => {
    const opts = { productId: "prod_solo", customerId: "cus_1", now };
    expect(codeMakesPlanFree(code({}, { percent_off: 50 }), opts)).toBe(false);
    expect(codeMakesPlanFree(code({}, { duration: "once" }), opts)).toBe(false);
    expect(codeMakesPlanFree(code({}, { duration: "repeating" }), opts)).toBe(false);
    expect(codeMakesPlanFree(code({}, { percent_off: null, amount_off: 4900 }), opts)).toBe(false);
  });
  it("an inactive, expired, used-up or invalid code keeps the card", () => {
    const opts = { productId: "prod_solo", customerId: "cus_1", now };
    expect(codeMakesPlanFree(code({ active: false }), opts)).toBe(false);
    expect(codeMakesPlanFree(code({ expires_at: Date.parse("2026-12-01") / 1000 }), opts)).toBe(
      false,
    );
    expect(codeMakesPlanFree(code({ max_redemptions: 10, times_redeemed: 10 }), opts)).toBe(false);
    expect(codeMakesPlanFree(code({}, { valid: false }), opts)).toBe(false);
  });
  it("a code for another customer, or another product, keeps the card", () => {
    const opts = { productId: "prod_solo", customerId: "cus_1", now };
    expect(codeMakesPlanFree(code({ customer: "cus_other" }), opts)).toBe(false);
    expect(codeMakesPlanFree(code({}, { applies_to: { products: ["prod_team"] } }), opts)).toBe(
      false,
    );
    expect(codeMakesPlanFree(code({}, { applies_to: { products: ["prod_solo"] } }), opts)).toBe(
      true,
    );
  });
  it("a minimum amount keeps the card (Stripe would refuse a $0 order)", () => {
    const opts = { productId: "prod_solo", customerId: "cus_1", now };
    expect(
      codeMakesPlanFree(
        code({ restrictions: { first_time_transaction: false, minimum_amount: 100 } as never }),
        opts,
      ),
    ).toBe(false);
  });
  it("a coupon Stripe didn't expand keeps the card", () => {
    const opts = { productId: "prod_solo", customerId: "cus_1", now };
    const c = code();
    (c.promotion as { coupon: unknown }).coupon = "c1";
    expect(codeMakesPlanFree(c, opts)).toBe(false);
  });
});

describe("review fixes (16 Dec)", () => {
  it("a minimum order in US dollars keeps the card", () => {
    const withUsdMinimum = code({
      restrictions: {
        first_time_transaction: false,
        minimum_amount: null,
        currency_options: { usd: { minimum_amount: 5000 } },
      } as unknown as Stripe.PromotionCode.Restrictions,
    });
    expect(
      codeMakesPlanFree(withUsdMinimum, { productId: "prod_solo", customerId: null, now }),
    ).toBe(false);
  });
  it("knows a subscription started with a free-forever code", () => {
    expect(isFreeCodeSubscription({ metadata: { free_code: "promo_1" } })).toBe(true);
    expect(isFreeCodeSubscription({ metadata: { organization_id: "org-1" } })).toBe(false);
    expect(isFreeCodeSubscription({ metadata: null })).toBe(false);
  });
});
