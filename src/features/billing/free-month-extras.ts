import "server-only";
import type Stripe from "stripe";
import type { ServiceClient } from "@/lib/supabase/service";
import * as Sentry from "@sentry/nextjs";
import { auditOrg, type BillingRecord } from "./billing-store";
import { PRICE_KEYS, type Interval } from "./catalog";
import { freeMonthExtraCents } from "./free-month-extras-copy";
import { priceId } from "./stripe-client";
import { billingFromSubscription, isExtraAccountKey } from "./subscription";

export {
  freeMonthExtraCents,
  freeMonthExtraDone,
  freeMonthExtraNote,
} from "./free-month-extras-copy";

// Extra accounts during the free month (Jason, 30 Nov). The free month is the full plan, and a
// 4th account (Team: 7th) is an extra as on any plan, but nothing is charged during the free
// month: the first bill gets the free days the extra was connected, then the normal $10 a month.
//
// How it works in Stripe:
// - The extra account item's quantity changes with proration_behavior "none". During a free trial
//   Stripe bills nothing for the trial ("Recurring charges for the subscription are free during
//   the trial"; changes during it make 0-amount lines: docs.stripe.com/billing/subscriptions/
//   trials/free-trials#update-subscription-in-trial), so a proration would be $0 anyway. At the
//   trial's end Stripe's first invoice bills every item for the next month in advance, so the
//   extra's normal $10 a month starts there by itself.
// - The free days the extra was connected are a pending invoice item on that subscription
//   (invoiceItems.create with `subscription`: "added to the next upcoming scheduled invoice" of
//   that subscription; docs.stripe.com/api/invoiceitems/create), which is the first invoice.
//   Removing an extra during the free month adds a negative item for the free days it gives back
//   ("a negative amount will reduce the amount_due"), never more than was added.
// - Waggle's other invoices (top-ups, usage at cost) are made with pending_invoice_items_behavior
//   "exclude", so they never pick these items up.

export type FreeMonthExtrasResult =
  | { ok: true; next: number; cents: number; chargeAt: Date }
  | { ok: false; reason: "not_trialing" | "none_to_remove" | "unavailable" };

/**
 * One more (or one fewer) extra account during the free month. `key` (one per tap) makes a retry
 * add the item once. The pending item is made before the quantity changes, and taken back off if
 * the change fails, so an account is never connected without its free days on the first bill.
 */
export async function changeFreeMonthExtras(
  db: ServiceClient,
  stripe: Stripe,
  bill: BillingRecord,
  input: { delta: 1 | -1; now: Date; key: string; actor: string },
): Promise<FreeMonthExtrasResult> {
  const { delta, now, key, actor } = input;
  if (!bill.stripe_subscription_id) return { ok: false, reason: "not_trialing" };
  let sub: Stripe.Subscription;
  try {
    sub = await stripe.subscriptions.retrieve(bill.stripe_subscription_id);
  } catch {
    return { ok: false, reason: "unavailable" };
  }
  if (sub.status !== "trialing" || !sub.trial_end) return { ok: false, reason: "not_trialing" };
  const item = sub.items.data.find((i) => isExtraAccountKey(i.price.lookup_key));
  const next = (item?.quantity ?? 0) + delta;
  if (next < 0) return { ok: false, reason: "none_to_remove" };

  const chargeAt = new Date(sub.trial_end * 1000);
  const perAccount = freeMonthExtraCents({ from: now, until: chargeAt });
  const cents =
    delta > 0 ? perAccount : -Math.min(perAccount, Math.max(0, bill.trial_extra_cents));
  const interval: Interval = bill.billing_interval === "year" ? "year" : "month";

  let pendingItem: string | null = null;
  let updated: Stripe.Subscription;
  try {
    if (cents !== 0) {
      const created = await stripe.invoiceItems.create(
        {
          customer: bill.stripe_customer_id,
          subscription: sub.id,
          amount: cents,
          currency: "usd",
          description:
            delta > 0
              ? "Extra connected account, free month days used"
              : "Extra connected account removed during the free month",
          period: { start: Math.floor(now.getTime() / 1000), end: sub.trial_end },
          metadata: { kind: "free_month_extra_account", organization_id: bill.organization_id },
        },
        { idempotencyKey: `${key}:item` },
      );
      pendingItem = created.id;
    }
    const items: Stripe.SubscriptionUpdateParams.Item[] =
      next === 0
        ? item
          ? [{ id: item.id, deleted: true }]
          : []
        : item
          ? [{ id: item.id, quantity: next }]
          : [{ price: await priceId(stripe, PRICE_KEYS.extraAccount(interval)), quantity: next }];
    updated = await stripe.subscriptions.update(sub.id, {
      items,
      proration_behavior: "none",
    });
  } catch (e) {
    if (pendingItem) await stripe.invoiceItems.del(pendingItem).catch(() => undefined);
    console.error("billing: free month extra account failed", {
      orgId: bill.organization_id,
      error: e instanceof Error ? e.message : "unknown",
    });
    return { ok: false, reason: "unavailable" };
  }
  // Stripe has it now (its webhook stores the quantity too); the pending total is Waggle's own.
  const { error } = await db
    .from("org_billing")
    .update({
      ...billingFromSubscription(updated),
      trial_extra_cents: Math.max(0, bill.trial_extra_cents + cents),
      updated_at: new Date().toISOString(),
    })
    .eq("organization_id", bill.organization_id);
  if (error) {
    console.error("billing: saving the free month extra failed", {
      orgId: bill.organization_id,
      error: error.message,
    });
  }
  await auditOrg(db, bill.organization_id, "billing.extra_accounts", actor, {
    extraAccounts: next,
    freeMonth: true,
    firstBillCents: cents,
    firstBillAt: chargeAt.toISOString(),
  });
  return { ok: true, next, cents, chargeAt };
}

/** Statuses where a free month ended without its first bill (nothing was invoiced). */
const ENDED_UNBILLED = ["canceled", "incomplete_expired"];

/**
 * Jobs route: a free month cancelled with extras waiting on its first bill. Stripe keeps pending
 * invoice items after a cancel ("they remain pending and can be billed on another invoice for
 * the customer. To prevent billing, manually delete them": docs.stripe.com/api/subscriptions/
 * cancel), so they're deleted here: the free month's extras are never charged without its first
 * bill. Idempotent: an item already gone is skipped, and the total is cleared once all are.
 */
export async function releaseCancelledFreeMonthExtras(deps: {
  db: ServiceClient;
  stripe: Stripe | null;
  shouldContinue: () => boolean;
}): Promise<{ released: number }> {
  const out = { released: 0 };
  if (!deps.stripe) return out;
  const { data, error } = await deps.db
    .from("org_billing")
    .select("organization_id, stripe_customer_id, trial_extra_cents")
    .in("status", ENDED_UNBILLED)
    .neq("trial_extra_cents", 0)
    .limit(20);
  if (error) throw new Error(`billing: reading cancelled free months failed: ${error.message}`);
  for (const row of data ?? []) {
    if (!deps.shouldContinue()) break;
    try {
      const items = await deps.stripe.invoiceItems.list({
        customer: row.stripe_customer_id,
        pending: true,
        limit: 100,
      });
      const ours = items.data.filter(
        (i) =>
          i.metadata?.kind === "free_month_extra_account" &&
          i.metadata?.organization_id === row.organization_id,
      );
      for (const i of ours) await deps.stripe.invoiceItems.del(i.id);
      await deps.db
        .from("org_billing")
        .update({ trial_extra_cents: 0, updated_at: new Date().toISOString() })
        .eq("organization_id", row.organization_id);
      await auditOrg(deps.db, row.organization_id, "billing.free_month_extras_released", "system", {
        items: ours.length,
        cents: row.trial_extra_cents,
      });
      out.released++;
    } catch (e) {
      Sentry.captureException(e, {
        extra: { orgId: row.organization_id, step: "free-month-extras-release" },
      });
    }
  }
  return out;
}
