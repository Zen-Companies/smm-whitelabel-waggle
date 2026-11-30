"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type Stripe from "stripe";
import { z } from "zod";
import { cancelUndoneKey, queueForOwners, queueQuietly } from "@/lib/crm";
import { getCurrentUser } from "@/lib/supabase/server";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { freeMonthCapped } from "./access";
import {
  auditOrg,
  loadBilling,
  loadFreePlan,
  trialConvertedKey,
  type BillingRecord,
} from "./billing-store";
import { endTrialNow } from "./end-trial";
import { PRICE_KEYS, type Interval } from "./catalog";
import {
  checkoutAllowed,
  checkoutTrialDays,
  EXTRAS,
  PLANS,
  isPaidPlanId,
  type PaidPlanId,
  type Plan,
  type PlanId,
} from "./plans";
import { loadPlans } from "./usage";
import { upgradeLine } from "./upgrade";
import { chargeTopUp, type TopUpCharge } from "./auto-top-up";
import { appUrl, getStripe, priceId } from "./stripe-client";
import { planPageReturn } from "./banners";
import { quietCancelPath } from "./checkout-return";
import { bankedDaysOf, firstCheckoutTrial } from "./promo";
import { loadPromotions } from "./promotions-store";
import { loadReferralForCheckout } from "./referrals";
import {
  billingFromSubscription,
  isExtraAccountKey,
  parsePlanKey,
  planIsLive,
  topUpRefusal,
  FREE_MONTH_NO_TOP_UPS,
} from "./subscription";

// Settings → Your plan (T86). Only the organization's Owner manages the bill (billing.view,
// T53); checked here too, since a Server Action is reachable without the page.

export type PlanActionState = {
  error?: string;
  done?: string;
  /** The confirm must be asked again with a new key (after a decline). */
  fresh?: boolean;
};

const PLAN_PATH = "/plan";
const orgIdSchema = z.string().uuid();

async function ownerOf(orgIdRaw: FormDataEntryValue | null) {
  const orgId = orgIdSchema.safeParse(orgIdRaw);
  if (!orgId.success) return null;
  const user = await getCurrentUser();
  const db = getServiceClient();
  const { data } = await db
    .from("organization_members")
    .select("role")
    .eq("organization_id", orgId.data)
    .eq("user_id", user.id)
    .maybeSingle();
  if (data?.role !== "owner") return null;
  return { orgId: orgId.data, user, db };
}

const NOT_OWNER = "Only the organization's Owner can change the plan.";
const NO_STRIPE = "Billing isn't set up on this server yet.";
const STRIPE_DOWN = "Couldn't reach our payment provider. Please try again in a minute.";

async function ensureCustomer(
  stripe: Stripe,
  db: ServiceClient,
  orgId: string,
  email: string | undefined,
  bill: BillingRecord | null,
): Promise<string> {
  if (bill) return bill.stripe_customer_id;
  const { data: org } = await db.from("organizations").select("name").eq("id", orgId).single();
  const customer = await stripe.customers.create(
    { name: org?.name, email, metadata: { organization_id: orgId } },
    { idempotencyKey: `customer:${orgId}` },
  );
  const { error } = await db
    .from("org_billing")
    .insert({ organization_id: orgId, stripe_customer_id: customer.id });
  if (error) {
    // Another tab got there first: use the stored customer.
    const again = await loadBilling(db, orgId);
    if (again) return again.stripe_customer_id;
    throw new Error(error.message);
  }
  return customer.id;
}

/** Stores the subscription now, so the page is right before the webhook lands. */
async function syncNow(db: ServiceClient, orgId: string, sub: Stripe.Subscription) {
  await db
    .from("org_billing")
    .update({ ...billingFromSubscription(sub), updated_at: new Date().toISOString() })
    .eq("organization_id", orgId);
}

/**
 * The page the upgrade pop-up was on, ready for Stripe's parameters: `/setup?step=2&upgrade=
 * accounts&platform=tiktok&` (its own query kept, the pop-up's reason set). Only a path on this
 * site; anything else returns to Your plan as before.
 */
function popupReturn(
  back: FormDataEntryValue | null,
  reason: FormDataEntryValue | null,
): string | null {
  if (typeof back !== "string" || typeof reason !== "string") return null;
  if (!/^\/(?![/\\])[^\s]{0,400}$/.test(back) || !/^[a-z_]{1,32}$/.test(reason)) return null;
  const url = new URL(back, "http://waggle.local");
  if (url.origin !== "http://waggle.local") return null;
  for (const k of ["checkout", "session_id", "welcome"]) url.searchParams.delete(k);
  url.searchParams.set("upgrade", reason);
  return `${url.pathname}?${url.searchParams.toString()}&`;
}

function readChoice(
  formData: FormData,
  plans: Record<PlanId, Plan>,
): { plan: PaidPlanId; interval: Interval } | null {
  const plan = formData.get("plan");
  const interval = formData.get("interval") === "year" ? "year" : "month";
  // "For sale" as staff set it on Staff → Plans. Free is no checkout; Business is a custom price
  // set on a call (Pricing Bible, 24 Nov), never a checkout or a switch, whatever staff set. So a
  // friend from a referral link can only take Solo or Team.
  if (!isPaidPlanId(plan) || !checkoutAllowed(plans[plan])) return null;
  if (interval === "year" && PLANS[plan].yearlyUsd === null) return null;
  return { plan, interval };
}

/**
 * Choose a plan (Solo or Team). From Free: Stripe Checkout with a card; the organization's first
 * paid plan starts with its first month free (Pricing Bible, 24 Nov). With a paid plan: switch it
 * in place, prorated.
 */
export async function choosePlan(
  _prev: PlanActionState,
  formData: FormData,
): Promise<PlanActionState> {
  const who = await ownerOf(formData.get("orgId"));
  if (!who) return { error: NOT_OWNER };
  const choice = readChoice(formData, await loadPlans(who.db));
  if (!choice) return { error: "That plan isn't available." };
  const stripe = getStripe();
  if (!stripe) return { error: NO_STRIPE };
  const { db, orgId, user } = who;
  const bill = await loadBilling(db, orgId);
  // From the pop-up: back to its page. From Your plan itself (its plan cards, HighLevel's
  // /plan?start=): back to Your plan with the success pop-up for that plan, which confirms the
  // checkout with Stripe and stores it, so the page shows the plan without a reload (QA, 25 Nov).
  const returnTo =
    popupReturn(formData.get("back"), formData.get("reason")) ?? planPageReturn(choice.plan);
  // After sign-up with a plan from the site (25 Nov): backing out of Checkout lands in setup on
  // Free, with no pop-up and no error.
  const quietCancel =
    formData.get("cancel") === "quiet" ? quietCancelPath(formData.get("back")) : null;

  let url: string | null = null;
  try {
    if (bill?.stripe_subscription_id && planIsLive(bill.status)) {
      const sub = await stripe.subscriptions.retrieve(bill.stripe_subscription_id);
      const planItem = sub.items.data.find((i) => parsePlanKey(i.price.lookup_key));
      const extraItem = sub.items.data.find((i) => isExtraAccountKey(i.price.lookup_key));
      const items: Stripe.SubscriptionUpdateParams.Item[] = [
        planItem
          ? {
              id: planItem.id,
              price: await priceId(stripe, PRICE_KEYS.plan(choice.plan, choice.interval)),
            }
          : { price: await priceId(stripe, PRICE_KEYS.plan(choice.plan, choice.interval)) },
      ];
      // Every item on a subscription shares its interval.
      if (extraItem) {
        items.push({
          id: extraItem.id,
          price: await priceId(stripe, PRICE_KEYS.extraAccount(choice.interval)),
        });
      }
      const updated = await stripe.subscriptions.update(sub.id, {
        items,
        proration_behavior: "create_prorations",
        cancel_at_period_end: false,
        metadata: { ...sub.metadata, organization_id: orgId },
      });
      await syncNow(db, orgId, updated);
      await auditOrg(db, orgId, "billing.plan_changed", user.id, {
        plan: choice.plan,
        interval: choice.interval,
        was: bill.plan,
      });
      // A pending cancel is undone by choosing a plan (30 Nov): HighLevel hears cancel_undone.
      // Queued here because the stored bill is already current when Stripe's webhook lands; the
      // same key there means it goes out once.
      if (bill.cancel_at_period_end && !billingFromSubscription(updated).cancel_at_period_end) {
        await auditOrg(db, orgId, "billing.cancel_undone", user.id, { subscription: sub.id });
        await queueQuietly(() =>
          queueForOwners(db, orgId, {
            event: "cancel_undone",
            dedupeKey: cancelUndoneKey(bill),
          }),
        );
      }
      revalidatePath(PLAN_PATH);
      return { done: `You're on ${PLANS[choice.plan].name} now.` };
    }

    const customer = await ensureCustomer(stripe, db, orgId, user.email, bill);
    // The Owner's time zone (QA, 25 Nov): the reminder email and HighLevel say the charge date
    // as Stripe charges it there. Only when the browser has reported one.
    const zone = await viewerTimeZone();
    if (zone !== "UTC") {
      await db.from("org_billing").update({ time_zone: zone }).eq("organization_id", orgId);
    }
    // The first paid plan starts with its first month free, with a card (24 Nov).
    const baseTrial = checkoutTrialDays(bill);
    const firstTime = baseTrial !== null;
    // Black Friday and referrals (23 Nov): a promotion's trial when it is longer (never shorter),
    // with nothing to type; banked referral months add to it.
    const ref = firstTime ? await loadReferralForCheckout(db, orgId) : null;
    const promotions = firstTime ? await loadPromotions() : null;
    const now = new Date();
    const free =
      ref && promotions
        ? firstCheckoutTrial({
            now,
            referred: ref.referred,
            referredAt: ref.referredAt,
            referralTrialDays: ref.referralTrialDays,
            bankedMonths: ref.bankedIds.length,
            bankedDays: bankedDaysOf(ref.banked, now, promotions),
            baseDays: baseTrial ?? undefined,
            promotions,
          })
        : null;
    const bankedIds = ref?.bankedIds ?? [];
    const trialDays = free ? free.days : null;
    const promoMeta =
      free && (free.reasons.length || bankedIds.length)
        ? {
            promo: free.reasons.join(",") || "banked",
            ...(bankedIds.length ? { banked_referrals: bankedIds.join(",") } : {}),
          }
        : {};
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer,
      line_items: [
        {
          price: await priceId(stripe, PRICE_KEYS.plan(choice.plan, choice.interval)),
          quantity: 1,
        },
      ],
      payment_method_collection: "always",
      subscription_data: {
        metadata: { organization_id: orgId, ...promoMeta },
        ...(trialDays ? { trial_period_days: trialDays } : {}),
      },
      allow_promotion_codes: false,
      // Prices are in US dollars (Pricing Bible): no local-currency conversion at checkout.
      adaptive_pricing: { enabled: false },
      // "first": only a first-time checkout tells the ads (StartTrial / Subscribe) on return.
      metadata: {
        organization_id: orgId,
        kind: "plan",
        ...(firstTime ? { first: "1" } : {}),
        ...promoMeta,
      },
      client_reference_id: orgId,
      // A first checkout comes back with its session id, so Your plan can ask Stripe what it
      // started and tell the ads (TrialConversionTag). Stripe fills {CHECKOUT_SESSION_ID}.
      // From the upgrade pop-up (23 Nov): back to the page it was on, the pop-up open again.
      success_url: appUrl(
        returnTo
          ? `${returnTo}checkout=done&session_id={CHECKOUT_SESSION_ID}`
          : firstTime
            ? `${PLAN_PATH}?checkout=done&session_id={CHECKOUT_SESSION_ID}`
            : `${PLAN_PATH}?checkout=done`,
      ),
      cancel_url: appUrl(
        quietCancel ??
          (returnTo ? `${returnTo}checkout=cancelled` : `${PLAN_PATH}?checkout=cancelled`),
      ),
    });
    await auditOrg(db, orgId, "billing.checkout_started", user.id, {
      plan: choice.plan,
      interval: choice.interval,
      trialDays,
    });
    url = session.url;
  } catch (e) {
    console.error("billing: choosing a plan failed", {
      orgId,
      error: e instanceof Error ? e.message : "unknown",
    });
    return { error: STRIPE_DOWN };
  }
  if (!url) return { error: STRIPE_DOWN };
  redirect(url);
}

/** Card, invoices and cancelling: Stripe's customer portal. */
export async function openBillingPortal(
  _prev: PlanActionState,
  formData: FormData,
): Promise<PlanActionState> {
  const who = await ownerOf(formData.get("orgId"));
  if (!who) return { error: NOT_OWNER };
  const stripe = getStripe();
  if (!stripe) return { error: NO_STRIPE };
  const bill = await loadBilling(who.db, who.orgId);
  if (!bill) return { error: "Choose a plan first." };
  let url: string;
  try {
    const configs = await stripe.billingPortal.configurations.list({ limit: 100 });
    const config = configs.data.find((c) => c.metadata?.waggle === "portal");
    const session = await stripe.billingPortal.sessions.create({
      customer: bill.stripe_customer_id,
      return_url: appUrl(PLAN_PATH),
      ...(config ? { configuration: config.id } : {}),
    });
    url = session.url;
  } catch (e) {
    console.error("billing: portal failed", {
      orgId: who.orgId,
      error: e instanceof Error ? e.message : "unknown",
    });
    return { error: STRIPE_DOWN };
  }
  redirect(url);
}

async function topUpCheckoutUrl(
  stripe: Stripe,
  db: ServiceClient,
  orgId: string,
  userId: string,
  bill: BillingRecord,
): Promise<string | null> {
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer: bill.stripe_customer_id,
    line_items: [{ price: await priceId(stripe, PRICE_KEYS.topUp), quantity: 1 }],
    metadata: { organization_id: orgId, kind: "top_up" },
    adaptive_pricing: { enabled: false },
    invoice_creation: {
      enabled: true,
      invoice_data: { metadata: { organization_id: orgId, kind: "top_up" } },
    },
    success_url: appUrl(`${PLAN_PATH}?top_up=done`),
    cancel_url: appUrl(PLAN_PATH),
  });
  await auditOrg(db, orgId, "billing.top_up_started", userId);
  return session.url;
}

/**
 * Why buying replies is refused, or null (topUpRefusal). A refusal during the free month is
 * audited: the owner tried, and is offered starting the plan instead (30 Nov).
 */
async function refuseTopUp(
  who: { db: ServiceClient; orgId: string; user: { id: string } },
  bill: BillingRecord | null,
  what: "top_up" | "auto_top_up",
): Promise<string | null> {
  const refused = topUpRefusal(bill);
  if (refused && bill?.status === "trialing") {
    await auditOrg(who.db, who.orgId, "billing.top_up_refused_free_month", who.user.id, { what });
  }
  return refused;
}

/** 200 more AI replies, one time, through Stripe's checkout page (no saved card). */
export async function buyTopUp(
  _prev: PlanActionState,
  formData: FormData,
): Promise<PlanActionState> {
  const who = await ownerOf(formData.get("orgId"));
  if (!who) return { error: NOT_OWNER };
  const stripe = getStripe();
  if (!stripe) return { error: NO_STRIPE };
  const bill = await loadBilling(who.db, who.orgId);
  const refused = await refuseTopUp(who, bill, "top_up");
  if (!bill || refused) return { error: refused ?? upgradeLine("top_up") };
  let url: string | null;
  try {
    url = await topUpCheckoutUrl(stripe, who.db, who.orgId, who.user.id, bill);
  } catch (e) {
    console.error("billing: top-up failed", {
      orgId: who.orgId,
      error: e instanceof Error ? e.message : "unknown",
    });
    return { error: STRIPE_DOWN };
  }
  if (!url) return { error: STRIPE_DOWN };
  redirect(url);
}

/**
 * One-click top-up (Pricing Bible, 18 Nov; design "Billing round 2"): after the owner confirms
 * in place, 200 more replies charged to the card on the plan right away. Not during the free
 * month (decided 30 Nov): running out there starts the plan now instead (endFreeMonthNow).
 * No saved card, or the bank wants the owner to confirm: Stripe's checkout page instead.
 * `nonce` (one per confirm) makes a double tap charge once.
 */
export async function buyTopUpNow(
  _prev: PlanActionState,
  formData: FormData,
): Promise<PlanActionState> {
  const who = await ownerOf(formData.get("orgId"));
  if (!who) return { error: NOT_OWNER };
  const nonce = z.uuid().safeParse(formData.get("nonce"));
  if (!nonce.success) return { error: "Reload the page and try again." };
  const stripe = getStripe();
  if (!stripe) return { error: NO_STRIPE };
  const bill = await loadBilling(who.db, who.orgId);
  const refused = await refuseTopUp(who, bill, "top_up");
  if (!bill || refused) return { error: refused ?? upgradeLine("top_up") };
  let r: TopUpCharge;
  try {
    r = await chargeTopUp(who.db, stripe, bill, {
      automatic: false,
      idempotencyKey: `top-up-now:${who.orgId}:${nonce.data}`,
      actor: who.user.id,
    });
  } catch (e) {
    console.error("billing: one-click top-up failed", {
      orgId: who.orgId,
      error: e instanceof Error ? e.message : "unknown",
    });
    return { error: STRIPE_DOWN };
  }
  if (r.ok) {
    revalidatePath(PLAN_PATH);
    revalidatePath("/inbox");
    revalidatePath("/today");
    return {
      done: `${EXTRAS.topUp.replies} more replies added. The receipt is on its way to your email.`,
    };
  }
  if (r.reason === "declined") {
    return { error: "Your bank declined it. Update your card, then try again.", fresh: true };
  }
  if (r.reason === "unavailable") return { error: STRIPE_DOWN };
  if (r.reason === "free_month") return { error: FREE_MONTH_NO_TOP_UPS };
  let url: string | null;
  try {
    url = await topUpCheckoutUrl(stripe, who.db, who.orgId, who.user.id, bill);
  } catch {
    return { error: STRIPE_DOWN };
  }
  if (!url) return { error: STRIPE_DOWN };
  redirect(url);
}

/** One more (or one fewer) connected account, $10 a month each, prorated. */
export async function changeExtraAccounts(
  _prev: PlanActionState,
  formData: FormData,
): Promise<PlanActionState> {
  const who = await ownerOf(formData.get("orgId"));
  if (!who) return { error: NOT_OWNER };
  const delta = formData.get("delta") === "-1" ? -1 : 1;
  const stripe = getStripe();
  if (!stripe) return { error: NO_STRIPE };
  const bill = await loadBilling(who.db, who.orgId);
  if (!bill?.stripe_subscription_id || !planIsLive(bill.status))
    return { error: upgradeLine("extra_account") };
  // A new organization's free month connects 1 account (30 Nov): more come with paying now.
  if (
    delta > 0 &&
    freeMonthCapped({ freePlan: await loadFreePlan(who.db, who.orgId), status: bill.status })
  ) {
    return { error: "Your free month includes 1 account. Start your plan now to connect more." };
  }
  const next = bill.extra_accounts + delta;
  if (next < 0) return { error: "There are no extra accounts to remove." };
  try {
    const sub = await stripe.subscriptions.retrieve(bill.stripe_subscription_id);
    const item = sub.items.data.find((i) => isExtraAccountKey(i.price.lookup_key));
    const interval: Interval = bill.billing_interval === "year" ? "year" : "month";
    const items: Stripe.SubscriptionUpdateParams.Item[] =
      next === 0
        ? item
          ? [{ id: item.id, deleted: true }]
          : []
        : item
          ? [{ id: item.id, quantity: next }]
          : [{ price: await priceId(stripe, PRICE_KEYS.extraAccount(interval)), quantity: next }];
    const updated = await stripe.subscriptions.update(sub.id, {
      items,
      proration_behavior: "create_prorations",
    });
    await syncNow(who.db, who.orgId, updated);
    await auditOrg(who.db, who.orgId, "billing.extra_accounts", who.user.id, {
      extraAccounts: next,
    });
  } catch (e) {
    console.error("billing: extra account failed", {
      orgId: who.orgId,
      error: e instanceof Error ? e.message : "unknown",
    });
    return { error: STRIPE_DOWN };
  }
  revalidatePath(PLAN_PATH);
  return {
    done:
      delta > 0
        ? `Added: one more account, $${EXTRAS.accountUsd} a month.`
        : "Removed one extra account.",
  };
}

/** Automatic top-up on or off (opt-in, at most twice a month, a receipt each time). */
export async function setAutoTopUp(
  _prev: PlanActionState,
  formData: FormData,
): Promise<PlanActionState> {
  const who = await ownerOf(formData.get("orgId"));
  if (!who) return { error: NOT_OWNER };
  const on = formData.get("on") === "1";
  // Free has no add-ons (19 Nov); the free month buys no replies (30 Nov). Off always works.
  const bill = await loadBilling(who.db, who.orgId);
  const refused = on ? await refuseTopUp(who, bill, "auto_top_up") : null;
  if (refused) return { error: refused };
  const { error } = await who.db
    .from("org_billing")
    .update({ auto_top_up: on, updated_at: new Date().toISOString() })
    .eq("organization_id", who.orgId);
  if (error) return { error: "Couldn't save. Please try again." };
  await auditOrg(who.db, who.orgId, "billing.auto_top_up", who.user.id, { on });
  revalidatePath(PLAN_PATH);
  return { done: on ? "Automatic top-up is on." : "Automatic top-up is off." };
}

/**
 * "Start Solo now · $49" (board C, approved 30 Nov): a new organization's free month connects 1
 * account, and no free month buys extra replies (30 Nov); this ends the free days now and charges
 * the plan on the card the free month started with (end-trial.ts says exactly how). Then the
 * tapped connect carries on by itself, or top-ups open. Any free month on a paid plan can end
 * early (a Free organization's trial too). A decline changes nothing and says so in place.
 * `nonce` (one per confirm) makes a double tap charge once.
 */
export async function endFreeMonthNow(
  _prev: PlanActionState,
  formData: FormData,
): Promise<PlanActionState> {
  const who = await ownerOf(formData.get("orgId"));
  if (!who) return { error: NOT_OWNER };
  const nonce = z.uuid().safeParse(formData.get("nonce"));
  if (!nonce.success) return { error: "Reload the page and try again." };
  const stripe = getStripe();
  if (!stripe) return { error: NO_STRIPE };
  const { db, orgId, user } = who;
  const bill = await loadBilling(db, orgId);
  if (!bill?.stripe_subscription_id || bill.status !== "trialing" || !isPaidPlanId(bill.plan)) {
    return { error: "Your free month has already ended. Reload the page to see your plan." };
  }
  const r = await endTrialNow(
    stripe,
    bill.stripe_subscription_id,
    `end-trial:${orgId}:${nonce.data}`,
  );
  if (!r.ok) {
    await auditOrg(db, orgId, "billing.free_month_end_failed", user.id, { reason: r.reason });
    if (r.reason === "declined") {
      return { error: "Your bank declined it. Update your card, then try again.", fresh: true };
    }
    if (r.reason === "needs_action") {
      return {
        error: "Your bank wants you to confirm this payment. Update your card, then try again.",
        fresh: true,
      };
    }
    if (r.reason === "not_trialing") {
      return { error: "Your free month has already ended. Reload the page to see your plan." };
    }
    return { error: STRIPE_DOWN, fresh: true };
  }
  // Stored now, so the tapped connect that carries on finds room (the webhook lands later and
  // changes nothing). Its first payment goes to HighLevel once (the webhook uses the same key).
  const row = billingFromSubscription(r.sub);
  await db
    .from("org_billing")
    .update({
      ...row,
      first_paid_at: bill.first_paid_at ?? new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("organization_id", orgId);
  await auditOrg(db, orgId, "billing.free_month_ended_early", user.id, {
    plan: row.plan,
    subscription: r.sub.id,
  });
  await queueQuietly(() =>
    queueForOwners(db, orgId, {
      event: "trial_converted",
      dedupeKey: trialConvertedKey(r.sub.id),
    }),
  );
  revalidatePath("/", "layout");
  return { done: `You’re on ${row.plan ? PLANS[row.plan].name : "your plan"} now.` };
}

/**
 * The locked screen's button after a free month or a plan ended (board B): "Start Solo · $49".
 * A first charge that failed (past due) is paid on its own invoice page, the pay link HighLevel
 * also emails; without one, Stripe's billing page to update the card (Stripe retries it). A
 * subscription that ended starts a new one at checkout, paid today (no second free month).
 */
export async function restartPlan(
  prev: PlanActionState,
  formData: FormData,
): Promise<PlanActionState> {
  const who = await ownerOf(formData.get("orgId"));
  if (!who) return { error: NOT_OWNER };
  const bill = await loadBilling(who.db, who.orgId);
  if (bill && (bill.status === "past_due" || bill.status === "unpaid")) {
    await auditOrg(who.db, who.orgId, "billing.restart_pay_invoice", who.user.id, {
      via: bill.pay_link ? "pay_link" : "portal",
    });
    if (bill.pay_link && /^https:\/\/[a-z0-9.-]*stripe\.com\//.test(bill.pay_link)) {
      redirect(bill.pay_link);
    }
    return openBillingPortal(prev, formData);
  }
  return choosePlan(prev, formData);
}
