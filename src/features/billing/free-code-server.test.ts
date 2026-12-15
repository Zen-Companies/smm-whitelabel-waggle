import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";

vi.mock("server-only", () => ({}));
const { findFreeCode } = await import("./free-code-server");

// TestFi (16 Dec): the server looks the typed code up in Stripe; only a free-forever code counts.
const now = new Date("2026-12-16T12:00:00Z");
function fakeStripe(found: unknown[], product = "prod_solo") {
  const list = vi.fn(async () => ({ data: found }));
  const stripe = {
    promotionCodes: { list },
    prices: { retrieve: vi.fn(async () => ({ product })) },
  } as unknown as Stripe;
  return { stripe, list };
}
const freeForever = {
  id: "promo_free",
  active: true,
  customer: null,
  expires_at: null,
  max_redemptions: null,
  times_redeemed: 0,
  restrictions: { first_time_transaction: false, minimum_amount: null },
  promotion: { type: "coupon", coupon: { percent_off: 100, duration: "forever", valid: true } },
};

describe("findFreeCode", () => {
  it("finds a free-forever code by what the owner typed, with its coupon", async () => {
    const { stripe, list } = fakeStripe([freeForever]);
    const r = await findFreeCode(stripe, {
      code: " TESTFI-QA-7K2 ",
      price: "price_solo",
      customer: "cus_1",
      now,
    });
    expect(r).toEqual({ id: "promo_free" });
    expect(list).toHaveBeenCalledWith({
      code: "TESTFI-QA-7K2",
      active: true,
      limit: 1,
      expand: ["data.promotion.coupon.applies_to"],
    });
  });
  it("a code that isn't free forever, or doesn't exist, keeps the card", async () => {
    const half = {
      ...freeForever,
      promotion: { type: "coupon", coupon: { percent_off: 50, duration: "forever", valid: true } },
    };
    expect(
      await findFreeCode(fakeStripe([half]).stripe, {
        code: "HALF",
        price: "p",
        customer: null,
        now,
      }),
    ).toBeNull();
    expect(
      await findFreeCode(fakeStripe([]).stripe, { code: "NOPE", price: "p", customer: null, now }),
    ).toBeNull();
  });
  it("refuses odd input before asking Stripe", async () => {
    const { stripe, list } = fakeStripe([freeForever]);
    expect(
      await findFreeCode(stripe, { code: "a b;drop", price: "p", customer: null, now }),
    ).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });
});

describe("findFreeCode: the code's product limit (review fix, 16 Dec)", () => {
  it("a free code limited to another product keeps the card", async () => {
    const extrasOnly = {
      ...freeForever,
      promotion: {
        type: "coupon",
        coupon: {
          percent_off: 100,
          duration: "forever",
          valid: true,
          applies_to: { products: ["prod_extra_accounts"] },
        },
      },
    };
    expect(
      await findFreeCode(fakeStripe([extrasOnly], "prod_solo").stripe, {
        code: "EXTRAS",
        price: "price_solo",
        customer: null,
        now,
      }),
    ).toBeNull();
  });
});
