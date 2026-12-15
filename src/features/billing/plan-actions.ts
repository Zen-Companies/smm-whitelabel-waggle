"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type Stripe from "stripe";
import { z } from "zod";
import { cancelUndoneKey, queueForOwners, queueQuietly } from "@/lib/crm";
import { getCurrentUser } from "@/lib/supabase/server";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { recordJourney } from "@/lib/journey";
import { auditOrg, loadBilling, type BillingRecord } from "./billing-store";
import { businessZone, firstChargeAt } from "./first-charge";
import { changeFreeMonthExtras, freeMonthExtraDone } from "./free-month-extras";
import { FREE_MONTH_SUBMIT_TEXT, PRICE_KEYS, type Interval } from "./catalog";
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
import { pickerReturns, quietCancelPath } from "./checkout-return";
import { checkoutPageHref, parseCheckoutPage } from "./checkout-page-link";
import { bankedDaysOf, firstCheckoutTrial } from "./promo";
import { findFreeCode } from "./free-code-server";
import { loadPromotions } from "./promotions-store";
import { loadReferralForCheckout } from "./referrals";
import {
  billingFromSubscription,
  isExtraAccountKey,
  parsePlanKey,
  planIsLive,
  topUpsAllowed,
} from "./subscription";
import { chargeDay } from "./trial-reminder";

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

/** Stripe fills this into a success URL with the Checkout Session's id. */
const SESSION = "{CHECKOUT_SESSION_ID}";

/**
 * The free month's way back from Checkout: the card check first (/api/billing/card-check), then
 * `ok` (the page with the success pop-up) or, when the card is refused, `no` (the cancel page,
 * where the locked screen says why). Stripe fills the session id in the outer URL only; the route
 * puts it into `ok` where SESSION_ID stands.
 */
function cardCheckReturn(ok: string, no: string): string {
  const q = new URLSearchParams({ ok: ok.replace(SESSION, "SESSION_ID"), no });
  return `/api/billing/card-check?session_id=${SESSION}&${q.toString()}`;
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
  // The plan picker before the card (approved 2 Dec): Free never lands in the dashboard's Your
  // plan; Cancel goes back to the picker, paying connects the platform they picked.
  const picker =
    formData.get("from") === "picker"
      ? pickerReturns(formData.get("connect"), formData.get("next"))
      : null;
  const returnTo =
    picker?.returnTo ??
    popupReturn(formData.get("back"), formData.get("reason")) ??
    planPageReturn(choice.plan);
  // After sign-up with a plan from the site (25 Nov): backing out of Checkout lands in setup on
  // Free, with no pop-up and no error.
  const quietCancel =
    picker?.cancelPath ??
    (formData.get("cancel") === "quiet" ? quietCancelPath(formData.get("back")) : null);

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

    // Our own checkout page (Febron, 3 Dec): a free month is paid for on app.gowaggle.ai with
    // Stripe's form inside it, not on Stripe's page. Anything else keeps Stripe's page.
    if (checkoutTrialDays(bill) !== null) {
      url = checkoutPageHref({
        plan: choice.plan,
        interval: choice.interval,
        returnTo,
        cancelPath:
          quietCancel ??
          (returnTo ? `${returnTo}checkout=cancelled` : `${PLAN_PATH}?checkout=cancelled`),
      });
    } else {
      const opened = await openPlanCheckout(stripe, who, choice, bill, {
        ui: "hosted",
        returnTo,
        quietCancel,
      });
      url = opened.url;
    }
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

/** A plan checkout's way back, as the page asked for it. */
interface CheckoutWayBack {
  ui: "hosted" | "elements";
  /** The page the success comes back to, ready for Stripe's parameters ("…?…&"), or null. */
  returnTo: string | null;
  /** Backing out: this page instead of `${returnTo}checkout=cancelled`. */
  quietCancel: string | null;
  /**
   * A promotion code that makes the plan free forever (TestFi, 16 Dec), checked by the server
   * (findFreeCode): applied up front, no card asked (if_required), no free month, no $1 check.
   */
  freeCode?: { id: string } | null;
}

/**
 * Opens a plan checkout for an organization with no live plan: Stripe's page ("hosted") or our
 * own page with Stripe's form in it ("elements", 3 Dec). The first paid plan starts with its free
 * days; recorded as checkout_opened (journey) and billing.checkout_started (audit).
 */
async function openPlanCheckout(
  stripe: Stripe,
  who: { db: ServiceClient; orgId: string; user: { id: string; email?: string } },
  choice: { plan: PaidPlanId; interval: Interval },
  bill: Awaited<ReturnType<typeof loadBilling>>,
  opts: CheckoutWayBack,
): Promise<{ url: string | null; clientSecret: string | null; returnUrl: string | null }> {
  const { db, orgId, user } = who;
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
  // A free-forever code (16 Dec): no free month to work out; it costs nothing from day one.
  const freeCode = opts.freeCode ?? null;
  const ref = firstTime && !freeCode ? await loadReferralForCheckout(db, orgId) : null;
  const promotions = firstTime && !freeCode ? await loadPromotions() : null;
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
  // The first charge (Febron, 3 Dec): when the free days end, so Checkout says "30 days free"
  // (trial_period_days); first-charge.ts.
  const firstCharge = trialDays ? firstChargeAt({ start: now, freeDays: trialDays }) : null;
  const promoMeta =
    free && (free.reasons.length || bankedIds.length)
      ? {
          promo: free.reasons.join(",") || "banked",
          ...(bankedIds.length ? { banked_referrals: bankedIds.join(",") } : {}),
        }
      : {};
  const cancelPath =
    opts.quietCancel ??
    (opts.returnTo ? `${opts.returnTo}checkout=cancelled` : `${PLAN_PATH}?checkout=cancelled`);
  const returnTo = opts.returnTo;
  const successPath = trialDays
    ? cardCheckReturn(
        returnTo
          ? `${returnTo}checkout=done&session_id=${SESSION}`
          : `${PLAN_PATH}?checkout=done&session_id=${SESSION}`,
        cancelPath,
      )
    : returnTo
      ? `${returnTo}checkout=done&session_id=${SESSION}`
      : firstTime
        ? `${PLAN_PATH}?checkout=done&session_id=${SESSION}`
        : `${PLAN_PATH}?checkout=done`;
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer,
    line_items: [
      {
        price: await priceId(stripe, PRICE_KEYS.plan(choice.plan, choice.interval)),
        quantity: 1,
      },
    ],
    // A free-forever code (16 Dec): Stripe asks for a card only if anything is due, which is
    // never. Every other checkout keeps asking for one.
    payment_method_collection: freeCode ? "if_required" : "always",
    ...(freeCode ? { discounts: [{ promotion_code: freeCode.id }] } : {}),
    subscription_data: {
      metadata: {
        organization_id: orgId,
        // The webhook knows a tester's plan by this (review fix, 16 Dec): not a paying customer.
        ...(freeCode ? { free_code: freeCode.id } : {}),
        ...promoMeta,
        ...(trialDays ? { free_days: String(trialDays) } : {}),
      },
      ...(trialDays ? { trial_period_days: trialDays } : {}),
    },
    // The free month's promise above the button (Febron, 3 Dec); our own page says it itself.
    ...(trialDays && opts.ui === "hosted"
      ? { custom_text: { submit: { message: FREE_MONTH_SUBMIT_TEXT } } }
      : {}),
    // Promo codes (owner, 11 Dec): made in Stripe (e.g. a 100% code for an outside QA team);
    // Stripe's page shows its own box, ours a "Have a promo code?" field (checkout-page-form.tsx).
    // (Stripe refuses both at once: a free-forever code is applied above instead.)
    ...(freeCode ? {} : { allow_promotion_codes: true }),
    // Prices are in US dollars (Pricing Bible): no local-currency conversion at checkout.
    adaptive_pricing: { enabled: false },
    // "first": only a first-time checkout tells the ads (StartTrial / Subscribe) on return.
    metadata: {
      organization_id: orgId,
      kind: "plan",
      // A free-forever code is a tester (review fix, 16 Dec): never told to the ads.
      ...(firstTime && !freeCode ? { first: "1" } : {}),
      // The free month's card is checked on the way back (card-check.ts).
      ...(trialDays ? { card_check: "1" } : {}),
      ...promoMeta,
      ...(freeCode ? { free_code: freeCode.id } : {}),
    },
    client_reference_id: orgId,
    // A first checkout comes back with its session id, so Your plan can ask Stripe what it
    // started and tell the ads (TrialConversionTag). Stripe fills {CHECKOUT_SESSION_ID}.
    // From the upgrade pop-up (23 Nov): back to the page it was on, the pop-up open again.
    // A free month comes back through the card check (no prepaid, a $1 hold released), which
    // then goes on to the same page, or back to the cancel page when the card is refused.
    ...(opts.ui === "elements"
      ? {
          // Our own page with Stripe's form (3 Dec): Stripe sends the owner to return_url.
          ui_mode: "elements" as const,
          return_url: appUrl(successPath),
        }
      : {
          success_url: appUrl(successPath),
          cancel_url: appUrl(cancelPath),
        }),
  });
  // P0 D2 (1 Dec): the audit log needs a business; this step is kept even before one.
  await recordJourney(db, {
    userId: user.id,
    organizationId: orgId,
    step: "checkout_opened",
    details: {
      plan: choice.plan,
      interval: choice.interval,
      trialDays,
      page: opts.ui,
      ...(freeCode ? { freeCode: freeCode.id } : {}),
    },
  });
  await auditOrg(db, orgId, "billing.checkout_started", user.id, {
    plan: choice.plan,
    interval: choice.interval,
    trialDays,
    firstChargeAt: firstCharge ? firstCharge.toISOString() : null,
    page: opts.ui,
    // TestFi (16 Dec): a checkout opened with a free-forever code, no card (rule 11).
    ...(freeCode ? { freeCode: freeCode.id } : {}),
  });
  return {
    url: session.url,
    clientSecret: session.client_secret,
    // Our own page (7 Dec): where the form goes once the card is in, the session id filled.
    returnUrl: session.return_url ? session.return_url.replace(SESSION, session.id) : null,
  };
}

type PageCheckoutInput = {
  orgId: string;
  plan: string;
  interval: string;
  ok: string | null;
  no: string;
};
type PageCheckoutResult =
  { clientSecret: string; returnUrl: string | null } | { notFree: true } | { error: string };

/**
 * Our own checkout page (3 Dec): opens the free month's checkout with Stripe's form on the page
 * (ui_mode "elements") and gives the form its key. Only for the Owner of an organization with no
 * live plan whose first paid plan still has its free month; anything else is refused. With `code`
 * (TestFi, 16 Dec): only a code that makes the plan free forever opens a checkout, with no card;
 * any other code answers `notFree` and the page applies it to its checkout as before.
 */
async function pageCheckout(
  input: PageCheckoutInput,
  code: string | null,
): Promise<PageCheckoutResult> {
  const who = await ownerOf(input.orgId);
  if (!who) return { error: NOT_OWNER };
  const page = parseCheckoutPage({
    plan: input.plan,
    interval: input.interval,
    ok: input.ok ?? undefined,
    no: input.no,
  });
  if (!page) return { error: "That plan isn't available." };
  const plans = await loadPlans(who.db);
  if (!checkoutAllowed(plans[page.plan])) return { error: "That plan isn't available." };
  const stripe = getStripe();
  if (!stripe) return { error: NO_STRIPE };
  const bill = await loadBilling(who.db, who.orgId);
  if (bill && planIsLive(bill.status)) return { error: "You already have a plan." };
  if (checkoutTrialDays(bill) === null) return { error: "That plan isn't available." };
  try {
    let freeCode: { id: string } | null = null;
    if (code !== null) {
      freeCode = await findFreeCode(stripe, {
        code,
        price: await priceId(stripe, PRICE_KEYS.plan(page.plan, page.interval)),
        customer: bill?.stripe_customer_id ?? null,
        now: new Date(),
      });
      if (!freeCode) return { notFree: true };
    }
    const opened = await openPlanCheckout(
      stripe,
      who,
      { plan: page.plan, interval: page.interval },
      bill,
      { ui: "elements", returnTo: page.returnTo, quietCancel: page.cancelPath, freeCode },
    );
    if (!opened.clientSecret) return { error: STRIPE_DOWN };
    return { clientSecret: opened.clientSecret, returnUrl: opened.returnUrl };
  } catch (e) {
    console.error("billing: opening the checkout page failed", {
      orgId: who.orgId,
      error: e instanceof Error ? e.message : "unknown",
    });
    return { error: STRIPE_DOWN };
  }
}

/** Our own checkout page's form (3 Dec). */
export async function startPageCheckout(
  input: PageCheckoutInput,
): Promise<{ clientSecret: string; returnUrl: string | null } | { error: string }> {
  const r = await pageCheckout(input, null);
  return "notFree" in r ? { error: STRIPE_DOWN } : r;
}

/**
 * "Have a promo code?" on our checkout page (TestFi, 16 Dec): a code that makes the plan free
 * forever opens a new checkout without a card; anything else answers `notFree`.
 */
export async function startFreeCodeCheckout(
  input: PageCheckoutInput & { code: string },
): Promise<PageCheckoutResult> {
  if (typeof input.code !== "string") return { notFree: true };
  return pageCheckout(input, input.code);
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
  // Solo and Team, in the free month too (Jason, 30 Nov); never Free.
  if (!bill || !topUpsAllowed(bill)) return { error: upgradeLine("top_up") };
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
 * in place, 200 more replies charged to the card on the plan right away, in the free month
 * too (Jason, 30 Nov).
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
  // Solo and Team, in the free month too (Jason, 30 Nov); never Free.
  if (!bill || !topUpsAllowed(bill)) return { error: upgradeLine("top_up") };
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
  if (r.reason === "no_plan") return { error: upgradeLine("top_up") };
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
  // In the free month (Jason, 30 Nov): nothing charged now; the free days the extra is
  // connected go on the first bill, then $10 a month (free-month-extras.ts).
  if (bill.status === "trialing") {
    const nonce = z.uuid().safeParse(formData.get("nonce"));
    const r = await changeFreeMonthExtras(who.db, stripe, bill, {
      delta,
      now: new Date(),
      key: `extra-free-month:${who.orgId}:${nonce.success ? nonce.data : crypto.randomUUID()}`,
      actor: who.user.id,
    });
    if (r.ok) {
      revalidatePath(PLAN_PATH);
      return {
        done: freeMonthExtraDone(
          delta,
          r.cents,
          chargeDay(r.chargeAt, businessZone(bill.time_zone)),
        ),
      };
    }
    if (r.reason === "none_to_remove") return { error: "There are no extra accounts to remove." };
    if (r.reason === "unavailable") return { error: STRIPE_DOWN };
    // The free month ended meanwhile: the paid way below.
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
        ? `Added: one more platform, $${EXTRAS.accountUsd} a month.`
        : "Removed one extra platform.",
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
  // Free has no add-ons (19 Nov); Solo and Team in the free month do (Jason, 30 Nov).
  const bill = await loadBilling(who.db, who.orgId);
  if (on && !topUpsAllowed(bill)) return { error: upgradeLine("top_up") };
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
