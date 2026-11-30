import type Stripe from "stripe";

// "Start Solo now · $49" during the free month (board C, approved 30 Nov): the free days end now
// and the plan is charged now, on the card the free month was started with. One Stripe call on
// the existing subscription (no new checkout):
//
//   subscriptions.update(id, { trial_end: "now", payment_behavior: "error_if_incomplete",
//                              proration_behavior: "always_invoice" })
//
// - `trial_end: "now"` ends the trial immediately; Stripe sets the billing cycle anchor to the
//   trial's end, so the plan renews monthly from today (Stripe API, Update a subscription,
//   trial_end; docs.stripe.com/billing/subscriptions/trials/free-trials, "To end a trial early").
// - `payment_behavior: "error_if_incomplete"`: if the first invoice can't be paid (declined, or
//   the bank wants the owner to confirm), Stripe refuses the update with an error (HTTP 402) and
//   the subscription stays in its free month, unchanged. Nothing half-done to reconcile.
// - `proration_behavior: "always_invoice"`: invoice right away in either billing mode (flexible
//   mode doesn't invoice an anchor reset without it; docs.stripe.com/billing/subscriptions/
//   billing-cycle). A free trial has nothing to prorate, so the invoice is the plan's full price.
//
// Pure apart from the Stripe client handed in (tests pass a fake; never a real Stripe call).

export type EndTrialResult =
  | { ok: true; sub: Stripe.Subscription }
  | { ok: false; reason: "not_trialing" | "declined" | "needs_action" | "unavailable" };

type StripeError = { type?: string; code?: string; decline_code?: string; statusCode?: number };

/** Pure: what a refused update means for the owner. */
export function endTrialFailure(e: unknown): "declined" | "needs_action" | "unavailable" {
  const err = (e ?? {}) as StripeError;
  const code = err.code ?? "";
  if (
    code === "authentication_required" ||
    code === "subscription_payment_intent_requires_action" ||
    code === "invoice_payment_intent_requires_action"
  ) {
    return "needs_action";
  }
  if (
    err.type === "StripeCardError" ||
    code === "card_declined" ||
    code === "expired_card" ||
    code === "insufficient_funds" ||
    code === "incorrect_cvc" ||
    err.statusCode === 402
  ) {
    return "declined";
  }
  return "unavailable";
}

export async function endTrialNow(
  stripe: { subscriptions: Pick<Stripe["subscriptions"], "retrieve" | "update"> },
  subscriptionId: string,
  idempotencyKey: string,
): Promise<EndTrialResult> {
  let current: Stripe.Subscription;
  try {
    current = await stripe.subscriptions.retrieve(subscriptionId);
  } catch {
    return { ok: false, reason: "unavailable" };
  }
  if (current.status !== "trialing") return { ok: false, reason: "not_trialing" };
  try {
    const sub = await stripe.subscriptions.update(
      subscriptionId,
      {
        trial_end: "now",
        payment_behavior: "error_if_incomplete",
        proration_behavior: "always_invoice",
      },
      { idempotencyKey },
    );
    // error_if_incomplete only returns once the first invoice is paid: active.
    if (sub.status !== "active") return { ok: false, reason: "unavailable" };
    return { ok: true, sub };
  } catch (e) {
    return { ok: false, reason: endTrialFailure(e) };
  }
}
