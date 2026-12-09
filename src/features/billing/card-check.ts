import "server-only";
import * as Sentry from "@sentry/nextjs";
import type Stripe from "stripe";
import type { ServiceClient } from "@/lib/supabase/service";
import { auditOrg, loadBilling } from "./billing-store";

// The card check when the free month starts (Jason, 30 Nov): no prepaid cards, and a $1 hold on
// the card, released right away. A card that fails never starts the free month and is never
// charged; the locked screen says so in place and lets the Owner add another card.
//
// How it works in Stripe:
// - The card is collected by Checkout in subscription mode with the free month (the trial). The
//   subscription's default_payment_method is that card; its `card.funding` is "credit", "debit",
//   "prepaid" or "unknown" (docs.stripe.com/api/payment_methods/object#payment_method_object-card-funding).
// - The hold is a PaymentIntent for $1 with capture_method "manual" (authorize only: "instructs
//   Stripe to authorize the amount but not capture it"), confirmed off session on the saved card,
//   then cancelled, which releases it (docs.stripe.com/payments/place-a-hold-on-a-payment-method,
//   "Cancel the authorization"; docs.stripe.com/refunds#cancel-payment: a PaymentIntent in
//   requires_capture can be cancelled). Nothing is ever captured.
// - A refused card: the trialing subscription is cancelled at once with invoice_now false and
//   prorate false (nothing billed), and the card is detached so the next Checkout doesn't offer
//   it again. The bill is stored as if no free month started, so a new card can start one.
//
// Runs on the return from Checkout (/api/billing/card-check), and from the jobs route for any
// free month whose Owner closed the page first. Existing trials were marked checked (migration).

export const CARD_CHECK_CENTS = 100;
export const CARD_REFUSED_LINE =
  "This card can’t be used for the free month. Please use a debit or credit card.";

export type CardRefusal = "prepaid" | "declined" | "needs_action" | "no_card";

/** Pure: refused before any hold: a prepaid card, or no card at all. Anything else is held. */
export function fundingRefusal(
  pm: { type: string; card?: { funding?: string | null } | null } | null,
): "prepaid" | "no_card" | null {
  if (!pm) return "no_card";
  return pm.card?.funding === "prepaid" ? "prepaid" : null;
}

type PaymentMethodLike = Pick<Stripe.PaymentMethod, "id" | "type"> & {
  card?: { funding?: string | null } | null;
};

/** The free month's card: the subscription's, else the customer's default. */
async function cardOf(stripe: Stripe, sub: Stripe.Subscription): Promise<PaymentMethodLike | null> {
  const own = sub.default_payment_method;
  if (own && typeof own !== "string") return own;
  if (typeof own === "string") return stripe.paymentMethods.retrieve(own);
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const customer = await stripe.customers.retrieve(customerId, {
    expand: ["invoice_settings.default_payment_method"],
  });
  if (customer.deleted) return null;
  const pm = customer.invoice_settings?.default_payment_method;
  if (!pm) return null;
  return typeof pm === "string" ? stripe.paymentMethods.retrieve(pm) : pm;
}

/** $1 authorized and released. Never captured. */
async function holdAndRelease(
  stripe: Stripe,
  input: { orgId: string; sub: Stripe.Subscription; pm: PaymentMethodLike },
): Promise<"released" | "declined" | "needs_action" | "unavailable"> {
  const { sub, pm } = input;
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  let pi: Stripe.PaymentIntent;
  try {
    pi = await stripe.paymentIntents.create(
      {
        amount: CARD_CHECK_CENTS,
        currency: "usd",
        customer,
        payment_method: pm.id,
        // The saved card decides the way to pay; never a redirect (the Owner isn't on a page).
        automatic_payment_methods: { enabled: true, allow_redirects: "never" },
        capture_method: "manual",
        confirm: true,
        off_session: true,
        description: "Waggle free month card check ($1 hold, released, never charged)",
        metadata: { kind: "card_check", organization_id: input.orgId, subscription: sub.id },
      },
      { idempotencyKey: `card-check:${sub.id}` },
    );
  } catch (e) {
    const err = e as { type?: string; code?: string; payment_intent?: { id?: string } };
    if (err.type !== "StripeCardError") return "unavailable";
    return err.code === "authentication_required" ? "needs_action" : "declined";
  }
  const release = () =>
    stripe.paymentIntents
      .cancel(pi.id, undefined, { idempotencyKey: `card-check-release:${sub.id}` })
      .catch((e: unknown) => {
        // An uncancelled hold lapses by itself (about 7 days); it is never captured.
        Sentry.captureException(e, { extra: { orgId: input.orgId, step: "card-check-release" } });
      });
  if (pi.status === "requires_capture") {
    await release();
    return "released";
  }
  await release();
  return pi.status === "requires_action" ? "needs_action" : "declined";
}

/** The free month never starts on a refused card: cancelled with nothing billed. */
async function refuse(
  db: ServiceClient,
  stripe: Stripe,
  input: {
    orgId: string;
    sub: Stripe.Subscription;
    pm: PaymentMethodLike | null;
    reason: CardRefusal;
    refusedBefore: string[];
    actor: string;
  },
): Promise<"refused" | "retry"> {
  const { orgId, sub, pm, reason, actor } = input;
  try {
    await stripe.subscriptions.cancel(
      sub.id,
      { invoice_now: false, prorate: false },
      { idempotencyKey: `card-refused:${sub.id}` },
    );
  } catch (e) {
    Sentry.captureException(e, { extra: { orgId, step: "card-check-cancel" } });
    return "retry";
  }
  if (pm) await stripe.paymentMethods.detach(pm.id).catch(() => undefined);
  const { error } = await db
    .from("org_billing")
    .update({
      stripe_subscription_id: null,
      plan: null,
      billing_interval: null,
      status: null,
      trial_ends_at: null,
      trial_days: null,
      current_period_end: null,
      cancel_at_period_end: false,
      extra_accounts: 0,
      trial_extra_cents: 0,
      ended_at: null,
      card_checked_at: null,
      card_refused_at: new Date().toISOString(),
      card_refused_reason: reason,
      card_refused_subscriptions: [...new Set([...input.refusedBefore, sub.id])],
      updated_at: new Date().toISOString(),
    })
    .eq("organization_id", orgId);
  if (error) throw new Error(`billing: saving the refused card failed: ${error.message}`);
  await auditOrg(db, orgId, "billing.card_refused", actor, { subscription: sub.id, reason });
  return "refused";
}

/**
 * Checks the free month's card once. "passed": stored as checked. "refused": the free month is
 * cancelled (nothing charged) and the locked screen says why. "retry": Stripe couldn't be
 * reached, nothing changed. "skipped": not a free month waiting for its check.
 */
export async function checkFreeMonthCard(
  db: ServiceClient,
  stripe: Stripe,
  orgId: string,
  opts: { actor: string },
): Promise<"passed" | "refused" | "retry" | "skipped"> {
  const bill = await loadBilling(db, orgId);
  if (!bill?.stripe_subscription_id || bill.status !== "trialing" || bill.card_checked_at) {
    return "skipped";
  }
  let sub: Stripe.Subscription;
  let pm: PaymentMethodLike | null;
  try {
    sub = await stripe.subscriptions.retrieve(bill.stripe_subscription_id, {
      expand: ["default_payment_method"],
    });
    if (sub.status !== "trialing") return "skipped";
    pm = await cardOf(stripe, sub);
  } catch {
    return "retry";
  }
  const base = {
    orgId,
    sub,
    pm,
    refusedBefore: bill.card_refused_subscriptions ?? [],
    actor: opts.actor,
  };
  const before = fundingRefusal(pm);
  if (before) return refuse(db, stripe, { ...base, reason: before });
  // Every way to pay is offered (Febron, 3 Dec): the prepaid rule and the $1 hold are for cards
  // (Apple Pay and Google Pay carry a card), so another way (a bank account, Cash App) passes
  // without the hold.
  const hold =
    pm!.type === "card" ? await holdAndRelease(stripe, { orgId, sub, pm: pm! }) : "released";
  if (hold === "unavailable") return "retry";
  if (hold !== "released") return refuse(db, stripe, { ...base, reason: hold });
  const { error } = await db
    .from("org_billing")
    .update({
      card_checked_at: new Date().toISOString(),
      card_refused_at: null,
      card_refused_reason: null,
    })
    .eq("organization_id", orgId);
  if (error) throw new Error(`billing: saving the card check failed: ${error.message}`);
  await auditOrg(db, orgId, "billing.card_checked", opts.actor, {
    subscription: sub.id,
    funding: pm!.card?.funding ?? pm!.type,
  });
  return "passed";
}

/**
 * Jobs route: free months whose card wasn't checked yet (the Owner closed the page before the
 * return from Checkout ran it). A few each run, oldest first.
 */
export async function checkPendingFreeMonthCards(deps: {
  db: ServiceClient;
  stripe: Stripe | null;
  shouldContinue: () => boolean;
}): Promise<{ checked: number; refused: number; retry: number }> {
  const out = { checked: 0, refused: 0, retry: 0 };
  if (!deps.stripe) return out;
  const { data, error } = await deps.db
    .from("org_billing")
    .select("organization_id")
    .eq("status", "trialing")
    .is("card_checked_at", null)
    .not("stripe_subscription_id", "is", null)
    .order("updated_at", { ascending: true })
    .limit(20);
  if (error) throw new Error(`billing: reading unchecked cards failed: ${error.message}`);
  for (const row of data ?? []) {
    if (!deps.shouldContinue()) break;
    try {
      const r = await checkFreeMonthCard(deps.db, deps.stripe, row.organization_id, {
        actor: "system",
      });
      if (r === "passed") out.checked++;
      else if (r === "refused") out.refused++;
      else if (r === "retry") out.retry++;
    } catch (e) {
      out.retry++;
      Sentry.captureException(e, { extra: { orgId: row.organization_id, step: "card-check" } });
    }
  }
  return out;
}
