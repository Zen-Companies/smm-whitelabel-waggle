import { queueUsageCharge } from "./usage-charges";
import { finalUsageWindow } from "./usage-windows";
import "server-only";
import type Stripe from "stripe";
import { writeAudit } from "@/lib/audit";
import { recordJourney } from "@/lib/journey";
import { markFreeMonthOnboardingDone } from "@/lib/setup/onboarding";
import {
  cancelUndoneKey,
  lifecycleEvents,
  organizationHasPaid,
  organizationOwners,
  queueForOwners,
  queueQuietly,
} from "@/lib/crm";
import { monthStart } from "@/lib/llm/spend";
import type { Database } from "@/lib/supabase/database.types";
import type { ServiceClient } from "@/lib/supabase/service";
import { EXTRAS } from "./plans";
import { earnsReferralReward, referralPlanQualifies } from "./referral-code";
import { markBankedUsed, markReferralRewardDue, queueReferralMonthsApplied } from "./referrals";
import { billingFromSubscription, carriedReplies, planIsLive } from "./subscription";
import { isFreeCodeSubscription } from "./free-code";
import { queueTrialReminder } from "./trial-reminder-send";

// The organization's bill as Waggle stores it (org_billing, reply_top_ups), and the Stripe events
// that keep it current. Database only: no calls to Stripe here.

export type BillingRecord = Database["public"]["Tables"]["org_billing"]["Row"];

export async function loadBilling(db: ServiceClient, orgId: string): Promise<BillingRecord | null> {
  const { data, error } = await db
    .from("org_billing")
    .select("*")
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error) throw new Error(`billing: reading the bill failed: ${error.message}`);
  return data;
}

/** The brand an organization-level audit row is written against (audit_log is per brand). */
export async function auditBrand(db: ServiceClient, orgId: string): Promise<string | null> {
  const { data } = await db
    .from("tenants")
    .select("id")
    .eq("organization_id", orgId)
    .is("offboarded_at", null)
    .order("created_at", { ascending: true })
    .limit(1);
  return data?.[0]?.id ?? null;
}

export async function auditOrg(
  db: ServiceClient,
  orgId: string,
  action: string,
  actor: string,
  details: Record<string, string | number | boolean | null> = {},
): Promise<void> {
  const tenantId = await auditBrand(db, orgId);
  if (tenantId) await writeAudit(db, { tenantId, action, actor, details: { ...details, orgId } });
}

/** AI replies sent between two dates across an organization's brands (only sent ones count). */
export async function countOrgReplies(
  db: ServiceClient,
  orgId: string,
  from: Date,
  to: Date,
): Promise<number> {
  const { data: brands } = await db.from("tenants").select("id").eq("organization_id", orgId);
  const ids = (brands ?? []).map((b) => b.id);
  if (ids.length === 0) return 0;
  const { count, error } = await db
    .from("drafts")
    .select("id", { count: "exact", head: true })
    .in("tenant_id", ids)
    .eq("owner_written", false)
    .gte("sent_at", from.toISOString())
    .lt("sent_at", to.toISOString());
  if (error) throw new Error(`billing: counting replies failed: ${error.message}`);
  return count ?? 0;
}

export interface TopUps {
  thisMonth: number;
  automaticThisMonth: number;
  carried: number;
}

/** This month's top-ups, and last month's unused replies carried over. */
export async function loadTopUps(
  db: ServiceClient,
  orgId: string,
  /** The plan's AI replies a month (used first, before top-ups). */
  planReplies: number,
  now: Date,
): Promise<TopUps> {
  const start = monthStart(now);
  const lastStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1));
  const { data } = await db
    .from("reply_top_ups")
    .select("replies, automatic, created_at")
    .eq("organization_id", orgId)
    .gte("created_at", lastStart.toISOString());
  const rows = data ?? [];
  const mine = rows.filter((r) => new Date(r.created_at) >= start);
  const last = rows.filter((r) => new Date(r.created_at) < start);
  const lastReplies = last.reduce((n, r) => n + r.replies, 0);
  const carried =
    lastReplies === 0
      ? 0
      : carriedReplies({
          planReplies,
          topUpReplies: lastReplies,
          used: await countOrgReplies(db, orgId, lastStart, start),
        });
  return {
    thisMonth: mine.reduce((n, r) => n + r.replies, 0) / EXTRAS.topUp.replies,
    automaticThisMonth: mine.filter((r) => r.automatic).length,
    carried,
  };
}

/**
 * Pure (no Free plan, 30 Nov): the first time a subscription is active it has been paid
 * (first_paid_at, kept for good); a live plan again clears the unpaid free month's "accounts
 * released" mark, so a later ending is swept again.
 */
export function paidFields(
  before: { first_paid_at: string | null; accounts_released_at: string | null } | null,
  status: string | null,
  now: Date,
): { first_paid_at?: string; accounts_released_at?: null } {
  return {
    ...(status === "active" && !before?.first_paid_at ? { first_paid_at: now.toISOString() } : {}),
    ...(planIsLive(status) && before?.accounts_released_at ? { accounts_released_at: null } : {}),
  };
}

/**
 * Pure (Jason, 30 Nov): the free month's extras waiting on the first bill (trial_extra_cents) are
 * on that bill once the subscription leaves its free month for a billed status (active, past due,
 * unpaid), so the running total is cleared. A free month that ends without a bill (cancelled)
 * keeps it until the jobs route deletes the pending items (free-month-extras.ts).
 */
export function trialExtrasAfter(
  before: { status: string | null; trial_extra_cents: number } | null,
  status: string | null,
): { trial_extra_cents?: 0 } {
  if (!before || before.status !== "trialing" || before.trial_extra_cents === 0) return {};
  return status && ["active", "past_due", "unpaid"].includes(status)
    ? { trial_extra_cents: 0 }
    : {};
}

/**
 * One trial_converted per subscription (its first payment happens once), whichever saw it
 * first: Stripe's webhook, or "Start Solo now" ending the free month in the app (30 Nov), which
 * stores the paid plan before the webhook lands.
 */
export const trialConvertedKey = (subscriptionId: string) => `trial_converted:${subscriptionId}`;

/** The organization id a subscription belongs to: its metadata, else the stored customer. */
async function orgForCustomer(
  db: ServiceClient,
  metadataOrg: string | undefined,
  customer: string,
) {
  if (metadataOrg) return metadataOrg;
  const { data } = await db
    .from("org_billing")
    .select("organization_id")
    .eq("stripe_customer_id", customer)
    .maybeSingle();
  return data?.organization_id ?? null;
}

const customerId = (c: string | { id: string } | null) =>
  c ? (typeof c === "string" ? c : c.id) : null;

/**
 * Applies one verified Stripe event to the stored bill. Returns what it did, for the webhook
 * row. Only database writes, no calls out (CLAUDE.md rule 3).
 */
export async function applyStripeEvent(db: ServiceClient, event: Stripe.Event): Promise<string> {
  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
    case "customer.subscription.trial_will_end":
    case "customer.subscription.paused":
    case "customer.subscription.resumed": {
      const sub = event.data.object;
      const row = billingFromSubscription(sub);
      const orgId = await orgForCustomer(db, sub.metadata.organization_id, row.stripe_customer_id);
      if (!orgId) return "ignored: no organization";
      // A free month whose card was refused (card-check.ts, 30 Nov) never started: none of its
      // events (created, a late trial_will_end, the cancel itself) change the bill.
      const stored = await loadBilling(db, orgId);
      if (stored?.card_refused_subscriptions?.includes(sub.id)) {
        return "ignored: card refused for the free month";
      }
      // Reminder before the first charge (Pricing Bible, 24 Nov): Stripe sends this 3 days before
      // the trial ends. Stored only; the jobs route emails the Owner(s), once per subscription.
      // Queued before the out-of-order checks below: a trial_will_end that lands after a newer
      // event is still the only one Stripe sends. Once per subscription, and the send step checks
      // the stored bill again (still trialing, not cancelling, not past the charge).
      if (event.type === "customer.subscription.trial_will_end") {
        const queued = await queueTrialReminder(db, orgId, sub);
        if (queued) {
          await auditOrg(db, orgId, "billing.trial_reminder_queued", "system", {
            subscription: sub.id,
          });
        }
      }
      const before = stored;
      const eventAt = new Date(event.created * 1000).toISOString();
      // Out of order: an older event never overwrites what a newer one stored.
      if (
        before?.stripe_event_at &&
        before.stripe_subscription_id === sub.id &&
        before.stripe_event_at > eventAt
      ) {
        return "ignored: older than the stored subscription";
      }
      // An old subscription's events never overwrite a newer one.
      if (
        before?.stripe_subscription_id &&
        before.stripe_subscription_id !== sub.id &&
        !planIsLive(row.status)
      ) {
        return "ignored: an older subscription";
      }
      const { error } = await db.from("org_billing").upsert(
        {
          organization_id: orgId,
          ...row,
          ...paidFields(before, row.status, new Date()),
          ...trialExtrasAfter(before, row.status),
          stripe_event_at: eventAt,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "organization_id" },
      );
      if (error) throw new Error(`billing: saving the subscription failed: ${error.message}`);
      // Usage at cost (18 Nov): a trial cancelled before its first invoice is charged its usage.
      if (
        event.type === "customer.subscription.deleted" &&
        sub.trial_start &&
        sub.trial_end &&
        sub.ended_at &&
        sub.ended_at <= sub.trial_end
      ) {
        await queueUsageCharge(db, orgId, {
          kind: "trial_end",
          start: sub.trial_start,
          end: sub.ended_at,
        });
      }
      // T89 A1 (13 Dec): a paid plan that ended (cancelled, or unpaid) is charged its usage since
      // its last bill: no renewal invoice comes after a cancel to carry it.
      const final = event.type === "customer.subscription.deleted" ? finalUsageWindow(sub) : null;
      if (final && row.plan) {
        await queueUsageCharge(db, orgId, { kind: "final", ...final });
      }
      // CRM (docs/ghl-plan.md): trial started, paid, failed, canceled… queued for the owners.
      // Database writes only; the jobs route sends them to HighLevel.
      const hasPaid =
        before && ["past_due", "canceled", "active"].includes(row.status)
          ? await organizationHasPaid(db, orgId)
          : false;
      const events = lifecycleEvents(before, row, hasPaid);
      // A free-forever code's plan (TestFi, review fix 16 Dec) is a tester's: HighLevel isn't told
      // it was paid for, and its start ends onboarding like a card checkout's free month does.
      const tester = isFreeCodeSubscription(sub);
      const lifecycle = tester ? events.filter((e) => e.event !== "trial_converted") : events;
      if (tester && events.some((e) => e.event === "trial_converted")) {
        await markFreeMonthOnboardingDone(db, { organizationId: orgId, userId: null });
      }
      for (const e of lifecycle) {
        // A kept plan (30 Nov) is keyed by the undo itself, so the in-app plan choice that
        // already queued it (plan-actions.ts) isn't sent twice.
        const undo = e.event === "cancel_undone" && before;
        // A failed payment names its unpaid invoice, so waggle_pay_link (30 Nov) is that one's.
        const invoice =
          e.event === "payment_failed" ? customerId(sub.latest_invoice ?? null) : null;
        await queueForOwners(db, orgId, {
          event: e.event,
          details: invoice ? { ...e.details, invoice } : e.details,
          dedupeKey: undo
            ? cancelUndoneKey(before)
            : e.event === "trial_converted"
              ? trialConvertedKey(sub.id)
              : `${event.id}:${e.event}`,
        });
        if (undo) {
          await auditOrg(db, orgId, "billing.cancel_undone", "system", { subscription: sub.id });
        }
      }
      // P0 D2 (1 Dec): the card step's outcome for each owner, even before a business exists.
      const step = lifecycle.some((e) => e.event === "trial_started")
        ? ("card_added" as const)
        : lifecycle.some((e) => e.event === "canceled" && !e.details.after_paying)
          ? ("trial_canceled" as const)
          : null;
      if (step) {
        for (const userId of await organizationOwners(db, orgId).catch(() => [])) {
          await recordJourney(db, {
            userId,
            organizationId: orgId,
            step,
            details: { plan: row.plan },
            once: `${step}:${sub.id}`,
          });
        }
      }
      // Give a month, get a month (GHL campaign, 24 Nov): the first plan's trial starts with the
      // friend's month or banked months, so those months are applied now (referral_rewarded).
      if (lifecycle.some((e) => e.event === "trial_started")) {
        // Onboarding P6 (owner, 11 Dec): the free month started, so onboarding is finished, like
        // the first win (the return from Checkout does it too, whichever lands first).
        await markFreeMonthOnboardingDone(db, { organizationId: orgId, userId: null });
        await queueQuietly(() =>
          queueReferralMonthsApplied(db, {
            orgId,
            promo: sub.metadata.promo,
            bankedIds: sub.metadata.banked_referrals,
            trialEndsAt: row.trial_ends_at,
            plan: row.plan,
          }),
        );
      }
      if (before?.plan !== row.plan || before?.status !== row.status) {
        await auditOrg(db, orgId, "billing.subscription", "system", {
          plan: row.plan,
          status: row.status,
          was: before ? `${before.plan}/${before.status}` : null,
        });
      }
      return `subscription ${row.plan}/${row.status}`;
    }
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const s = event.data.object;
      // Referrals (23 Nov): a first plan checkout that used banked months in its trial.
      if (
        s.metadata?.kind === "plan" &&
        s.metadata.banked_referrals &&
        s.metadata.organization_id
      ) {
        return (
          (await markBankedUsed(
            db,
            s.metadata.organization_id,
            s.metadata.banked_referrals,
            s.id,
          )) || "ignored"
        );
      }
      if (s.metadata?.kind !== "top_up" || s.payment_status !== "paid") return "ignored";
      const orgId = s.metadata.organization_id;
      if (!orgId) return "ignored: no organization";
      return addTopUp(db, orgId, s.id, false);
    }
    case "checkout.session.expired": {
      // Drop-offs (3 Dec): a plan checkout that was opened and left. Stripe expires an unpaid
      // session after 24 hours; the timeline (Staff → Customers) shows when, and whether a card
      // was ever entered (Stripe attaches no payment method to an untouched session).
      const s = event.data.object;
      const orgId = s.metadata?.organization_id;
      if (s.metadata?.kind !== "plan" || !orgId) return "ignored";
      await auditOrg(db, orgId, "billing.checkout_expired", "system", {
        session: s.id,
        opened_at: new Date(s.created * 1000).toISOString(),
        free_month: s.metadata.card_check === "1",
      });
      // Walter's checkout-abandoned email (3 Dec): stored for the sender, like every CRM event.
      // Not when the organization already has a plan (review fix, 16 Dec): a free-forever code
      // opens a second checkout and leaves the first one to expire.
      const { data: current } = await db
        .from("org_billing")
        .select("status")
        .eq("organization_id", orgId)
        .maybeSingle();
      if (current && planIsLive(current.status)) return "checkout expired";
      await queueQuietly(() =>
        queueForOwners(db, orgId, {
          event: "checkout_abandoned",
          details: { free_month: s.metadata?.card_check === "1" },
          dedupeKey: `checkout_abandoned:${s.id}`,
        }),
      );
      return "checkout expired";
    }
    case "invoice.created": {
      // Usage at cost (18 Nov): a renewal invoice in draft gets this cycle's pay-per-use, added
      // by the jobs route before Stripe finalizes it (about an hour).
      const inv = event.data.object;
      if (inv.billing_reason !== "subscription_cycle" || inv.status !== "draft" || !inv.id) {
        return "ignored";
      }
      const orgId = await orgForCustomer(db, undefined, customerId(inv.customer) ?? "");
      if (!orgId) return "ignored: no organization";
      return queueUsageCharge(db, orgId, {
        kind: "invoice",
        invoiceId: inv.id,
        start: inv.period_start,
        end: inv.period_end,
      });
    }
    case "invoice.payment_failed": {
      // waggle_pay_link (30 Nov): the unpaid invoice's hosted page, where the owner pays with a
      // new card without signing in. Stored only; the CRM sender reads it for payment_failed.
      const inv = event.data.object;
      if (!inv.id || !inv.hosted_invoice_url) return "ignored";
      const orgId = await orgForCustomer(db, undefined, customerId(inv.customer) ?? "");
      if (!orgId) return "ignored: no organization";
      const { error } = await db
        .from("org_billing")
        .update({ pay_link: inv.hosted_invoice_url, pay_link_invoice: inv.id })
        .eq("organization_id", orgId);
      if (error) throw new Error(`billing: saving the pay link failed: ${error.message}`);
      return "pay link stored";
    }
    case "invoice.paid": {
      const inv = event.data.object;
      // Top-ups charged to the saved card (automatic, or one click); a checkout's own invoice
      // ("top_up") is counted by its session instead.
      const kind = inv.metadata?.kind;
      // Referrals (23 Nov): a referred organization's first real payment earns its referrer a
      // month. Database only; the jobs route credits it.
      if (earnsReferralReward(inv)) {
        const payer = await orgForCustomer(db, undefined, customerId(inv.customer) ?? "");
        if (!payer) return "ignored";
        // The friend must be on Solo or Team (24 Nov): Business is set up on a call, not a referral.
        const bill = await loadBilling(db, payer);
        if (!referralPlanQualifies(bill?.plan)) return "ignored: plan not in the referral offer";
        return (await markReferralRewardDue(db, payer)) || "ignored";
      }
      if (kind !== "auto_top_up" && kind !== "top_up_now") return "ignored";
      const orgId =
        inv.metadata?.organization_id ??
        (await orgForCustomer(db, undefined, customerId(inv.customer) ?? ""));
      if (!orgId || !inv.id) return "ignored: no organization";
      return addTopUp(db, orgId, inv.id, kind === "auto_top_up");
    }
    default:
      return "ignored";
  }
}

async function addTopUp(
  db: ServiceClient,
  orgId: string,
  ref: string,
  automatic: boolean,
): Promise<string> {
  const { data, error } = await db
    .from("reply_top_ups")
    .upsert(
      { organization_id: orgId, replies: EXTRAS.topUp.replies, stripe_ref: ref, automatic },
      { onConflict: "stripe_ref", ignoreDuplicates: true },
    )
    .select("id");
  if (error) throw new Error(`billing: saving the top-up failed: ${error.message}`);
  // Recorded already (by the one-click action or a retried event): nothing more to log.
  if (!data?.length) return "top-up already recorded";
  await auditOrg(db, orgId, "billing.top_up", "system", {
    replies: EXTRAS.topUp.replies,
    automatic,
    ref,
  });
  return `top-up +${EXTRAS.topUp.replies}${automatic ? " (automatic)" : ""}`;
}

/**
 * Whether the organization has the Free plan (organizations.free_plan, no Free plan for new
 * sign-ups, 30 Nov): every organization from before the cutover, and any made while Staff →
 * Switches said Free. An organization that can't be read counts as Free: never locked by mistake.
 */
export async function loadFreePlan(db: ServiceClient, orgId: string): Promise<boolean> {
  const { data, error } = await db
    .from("organizations")
    .select("free_plan")
    .eq("id", orgId)
    .maybeSingle();
  if (error) throw new Error(`billing: reading the organization failed: ${error.message}`);
  return data?.free_plan ?? true;
}
