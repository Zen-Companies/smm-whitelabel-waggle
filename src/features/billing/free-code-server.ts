import "server-only";
import type Stripe from "stripe";
import { codeMakesPlanFree } from "./free-code";

/**
 * TestFi (owner, 16 Dec): the promotion code the owner typed, if it makes this plan free forever
 * (codeMakesPlanFree), else null. Looked up in Stripe by the code itself; never trusted from the
 * browser. The code is not logged.
 */
export async function findFreeCode(
  stripe: Stripe,
  input: { code: string; price: string; customer: string | null; now: Date },
): Promise<{ id: string } | null> {
  const code = input.code.trim();
  if (!/^[A-Za-z0-9-]{1,100}$/.test(code)) return null;
  const { data } = await stripe.promotionCodes.list({
    code,
    active: true,
    limit: 1,
    // applies_to only comes when asked for (review fix, 16 Dec): the product limit is checked.
    expand: ["data.promotion.coupon.applies_to"],
  });
  const found = data[0];
  if (!found) return null;
  const price = await stripe.prices.retrieve(input.price);
  const productId = typeof price.product === "string" ? price.product : price.product.id;
  return codeMakesPlanFree(found, { productId, customerId: input.customer, now: input.now })
    ? { id: found.id }
    : null;
}
