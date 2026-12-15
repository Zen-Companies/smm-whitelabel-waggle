// A promotion code that makes the plan free forever (TestFi, owner 16 Dec): such a code lets the
// owner check out without a card and without the $1 card check, so outside testers go through
// the real sign-up and checkout. Anything less keeps today's checkout (card always). Pure.

import type Stripe from "stripe";

/**
 * Pure: whether this promotion code makes the plan cost nothing, for good: active, 100% off,
 * forever, still redeemable, for this customer (or anyone) and this product (or any), and no
 * minimum amount (Stripe would refuse a $0 order). A coupon Stripe didn't expand doesn't count.
 */
export function codeMakesPlanFree(
  code: Stripe.PromotionCode,
  ctx: { productId: string | null; customerId: string | null; now: Date },
): boolean {
  if (!code.active) return false;
  if (code.expires_at !== null && code.expires_at * 1000 <= ctx.now.getTime()) return false;
  if (code.max_redemptions !== null && code.times_redeemed >= code.max_redemptions) return false;
  const owner = typeof code.customer === "string" ? code.customer : (code.customer?.id ?? null);
  if (owner && owner !== ctx.customerId) return false;
  if (code.restrictions?.minimum_amount) return false;
  // A minimum set per currency counts too (review fix, 16 Dec): our prices are US dollars.
  if (code.restrictions?.currency_options?.usd?.minimum_amount) return false;
  const coupon = code.promotion?.coupon;
  if (!coupon || typeof coupon === "string") return false;
  if (!coupon.valid || coupon.percent_off !== 100 || coupon.duration !== "forever") return false;
  const products = coupon.applies_to?.products;
  if (products && products.length && (!ctx.productId || !products.includes(ctx.productId))) {
    return false;
  }
  return true;
}

/**
 * Pure (review fix, 16 Dec): a subscription started with a free-forever code (its metadata carries
 * `free_code`, set at checkout). Such a plan is a tester's: not a paying customer for HighLevel or
 * the ads, and no usage at cost is charged to it (there is no card).
 */
export function isFreeCodeSubscription(sub: {
  metadata: Record<string, string> | null | undefined;
}): boolean {
  return !!sub.metadata?.free_code;
}
