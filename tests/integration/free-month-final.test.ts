import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chargeTopUp } from "@/features/billing/auto-top-up";
import { applyStripeEvent, loadBilling } from "@/features/billing/billing-store";
import { checkFreeMonthCard } from "@/features/billing/card-check";
import { changeFreeMonthExtras } from "@/features/billing/free-month-extras";
import { checkoutTrialDays } from "@/features/billing/plans";
import { loadSignupMode, saveSignupMode } from "@/features/billing/signup-mode";
import {
  accountLimitKind,
  loadOrgAccess,
  loadOrgPlan,
  roomForAnotherAccount,
} from "@/features/billing/usage";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// The free month's final rules (Jason, 30 Nov), against local Supabase. Stripe is a fake that
// records every call: nothing is sent to Stripe (CLAUDE.md rule 14). The Staff switch is shared by
// the whole database, so it's put back to what it was after these tests.

const db = serviceClient();
const DAY = 86_400_000;
const userIds: string[] = [];
const tenantIds: string[] = [];
const orgIds: string[] = [];
let switchBefore: "trial" | "free" = "trial";

async function newOwner(name: string) {
  const { data, error } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  if (error || !data.user) throw error ?? new Error("no user");
  userIds.push(data.user.id);
  const { data: rows } = await db.rpc("create_owner_tenant", {
    p_user_id: data.user.id,
    p_name: name,
  });
  const tenantId = rows![0]!.tenant_id;
  tenantIds.push(tenantId);
  const { data: t } = await db
    .from("tenants")
    .select("organization_id")
    .eq("id", tenantId)
    .single();
  const orgId = t!.organization_id!;
  orgIds.push(orgId);
  return { userId: data.user.id, tenantId, orgId };
}

const subId = (orgId: string) => `sub_fm_${orgId.slice(0, 8)}`;
const cusId = (orgId: string) => `cus_fm_${orgId.slice(0, 8)}`;

async function freeMonth(orgId: string, over: Record<string, unknown> = {}) {
  const { error } = await db.from("org_billing").upsert(
    {
      organization_id: orgId,
      stripe_customer_id: cusId(orgId),
      stripe_subscription_id: subId(orgId),
      plan: "solo",
      billing_interval: "month",
      status: "trialing",
      trial_days: 30,
      trial_ends_at: new Date(Date.now() + 20 * DAY).toISOString(),
      card_checked_at: null,
      ...over,
    },
    { onConflict: "organization_id" },
  );
  if (error) throw error;
}

async function connect(tenantId: string, platform: string) {
  const { error } = await db.from("social_accounts").insert({
    tenant_id: tenantId,
    zernio_account_id: `acc_${randomUUID().slice(0, 8)}`,
    platform,
  });
  if (error) throw error;
}

/** A Stripe subscription in its free month, as Stripe returns it. */
function trialSub(orgId: string, extras: number, trialEndMs: number) {
  const end = Math.floor(trialEndMs / 1000);
  return {
    id: subId(orgId),
    status: "trialing",
    customer: cusId(orgId),
    cancel_at_period_end: false,
    trial_end: end,
    trial_start: end - 28 * 86_400,
    metadata: { organization_id: orgId, free_days: "30" },
    default_payment_method: null as unknown,
    items: {
      data: [
        {
          id: "si_plan",
          quantity: 1,
          current_period_end: end,
          price: { lookup_key: "waggle_solo_monthly", unit_amount: 4900 },
        },
        ...(extras
          ? [
              {
                id: "si_extra",
                quantity: extras,
                current_period_end: end,
                price: { lookup_key: "waggle_extra_account_monthly", unit_amount: 1000 },
              },
            ]
          : []),
      ],
    },
  };
}

/** Records every call; never reaches Stripe. */
function fakeStripe(orgId: string, opts: { funding?: string; trialEndMs: number }) {
  let extras = 0;
  const pm = { id: "pm_fm", type: "card", card: { funding: opts.funding ?? "credit" } };
  const sub = () => ({ ...trialSub(orgId, extras, opts.trialEndMs), default_payment_method: pm });
  const raw = {
    subscriptions: {
      retrieve: vi.fn(async () => sub()),
      update: vi.fn(async (_id: string, p: { items: Array<{ quantity?: number; deleted?: boolean }> }) => {
        const i = p.items[0]!;
        extras = i.deleted ? 0 : (i.quantity ?? extras);
        return sub();
      }),
      cancel: vi.fn(async () => ({ ...sub(), status: "canceled" })),
    },
    prices: {
      list: vi.fn(async () => ({ data: [{ id: "price_extra_monthly", lookup_key: "waggle_extra_account_monthly" }] })),
    },
    invoiceItems: {
      create: vi.fn(async () => ({ id: `ii_${randomUUID().slice(0, 6)}` })),
      del: vi.fn(),
    },
    paymentIntents: {
      create: vi.fn(async () => ({ id: "pi_fm", status: "requires_capture" })),
      cancel: vi.fn(async () => ({ id: "pi_fm", status: "canceled" })),
      capture: vi.fn(),
    },
    paymentMethods: { detach: vi.fn(async () => pm) },
    customers: { retrieve: vi.fn(async () => ({ id: cusId(orgId), invoice_settings: {} })) },
    invoices: {
      create: vi.fn(async () => ({ id: `in_fm_${orgId.slice(0, 8)}` })),
      retrieve: vi.fn(async () => ({ id: `in_fm_${orgId.slice(0, 8)}`, status: "draft", lines: { data: [] } })),
      finalizeInvoice: vi.fn(async () => ({ id: `in_fm_${orgId.slice(0, 8)}`, status: "open" })),
      pay: vi.fn(async () => ({ id: `in_fm_${orgId.slice(0, 8)}`, status: "paid" })),
      voidInvoice: vi.fn(),
    },
  };
  return { stripe: raw as unknown as Stripe, raw };
}

async function audited(orgId: string, action: string) {
  const { data: brands } = await db.from("tenants").select("id").eq("organization_id", orgId);
  const { count } = await db
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .in(
      "tenant_id",
      (brands ?? []).map((b) => b.id),
    )
    .eq("action", action);
  return count ?? 0;
}

beforeAll(async () => {
  // A Stripe key so the gate is on, and the extra account price is found by lookup key through
  // the fake (nothing is ever sent to Stripe here).
  process.env.STRIPE_SECRET_KEY ??= "sk_test_integration_never_used";
  switchBefore = await loadSignupMode(db);
  await saveSignupMode(db, "trial", (await newOwner("Switch staff fm")).userId);
});

afterAll(async () => {
  await saveSignupMode(db, switchBefore, userIds[0]!);
  await db.from("signup_settings_changes").delete().eq("changed_by", userIds[0]!);
  for (const id of tenantIds) await db.from("tenants").delete().eq("id", id);
  for (const id of orgIds) await db.from("organizations").delete().eq("id", id);
  for (const id of userIds) await db.auth.admin.deleteUser(id);
});

describe("the free month is the full plan", () => {
  it("Solo's 3 accounts; a 4th is an extra, added to the first bill and not charged now", async () => {
    const { orgId, tenantId, userId } = await newOwner("Full Plan Bakery");
    const trialEndMs = Date.now() + 20 * DAY;
    await freeMonth(orgId, {
      trial_ends_at: new Date(trialEndMs).toISOString(),
      card_checked_at: new Date().toISOString(),
    });
    const plan = await loadOrgPlan(db, orgId);
    expect(plan).toMatchObject({ plan: "solo", freeMonth: true, extraAccounts: 0 });
    expect(plan!.details.accounts).toBe(3);
    await connect(tenantId, "instagram");
    await connect(tenantId, "facebook");
    expect(await roomForAnotherAccount(db, tenantId)).toBe(true);
    await connect(tenantId, "tiktok");
    expect(await roomForAnotherAccount(db, tenantId)).toBe(false);
    // The "accounts all in use" line with the extra, as on any plan (no Start Solo now pop-up).
    expect(await accountLimitKind(db, orgId)).toBe("plan");

    const { stripe, raw } = fakeStripe(orgId, { trialEndMs });
    const now = new Date();
    const r = await changeFreeMonthExtras(db, stripe, (await loadBilling(db, orgId))!, {
      delta: 1,
      now,
      key: `it-${orgId}`,
      actor: userId,
    });
    expect(r.ok).toBe(true);
    // 20 free days left at $10 × 12 ÷ 365 a day ≈ $6.58, pending on the first invoice.
    const item = raw.invoiceItems.create.mock.calls[0] as unknown as [
      Stripe.InvoiceItemCreateParams,
    ];
    expect(item[0]).toMatchObject({ subscription: subId(orgId), currency: "usd" });
    expect(item[0].amount).toBeGreaterThanOrEqual(657);
    expect(item[0].amount).toBeLessThanOrEqual(658);
    expect(raw.subscriptions.update.mock.calls[0]![1]).toMatchObject({
      proration_behavior: "none",
    });
    // Nothing is charged during the free month.
    expect(raw.paymentIntents.create).not.toHaveBeenCalled();
    expect(raw.invoices.create).not.toHaveBeenCalled();
    expect(raw.invoices.pay).not.toHaveBeenCalled();

    const after = await loadBilling(db, orgId);
    expect(after).toMatchObject({ extra_accounts: 1, status: "trialing" });
    expect(after!.trial_extra_cents).toBe(item[0].amount);
    expect(await roomForAnotherAccount(db, tenantId)).toBe(true);
    expect(await audited(orgId, "billing.extra_accounts")).toBe(1);

    // Removing it in the free month gives back the free days left, never more than was added.
    const back = await changeFreeMonthExtras(db, stripe, after!, {
      delta: -1,
      now: new Date(now.getTime() + 5 * DAY),
      key: `it-${orgId}-2`,
      actor: userId,
    });
    expect(back.ok).toBe(true);
    const credit = (raw.invoiceItems.create.mock.calls[1] as unknown as [
      Stripe.InvoiceItemCreateParams,
    ])[0].amount!;
    expect(credit).toBeLessThan(0);
    expect(-credit).toBeLessThan(item[0].amount!);
    const end = await loadBilling(db, orgId);
    expect(end).toMatchObject({ extra_accounts: 0 });
    expect(end!.trial_extra_cents).toBe(item[0].amount! + credit);
  });
});

describe("the card check when the free month starts", () => {
  it("a $1 hold is placed and released (never captured), and the free month goes on", async () => {
    const { orgId } = await newOwner("Good Card Deli");
    await freeMonth(orgId);
    const { stripe, raw } = fakeStripe(orgId, { trialEndMs: Date.now() + 27 * DAY });
    expect(await checkFreeMonthCard(db, stripe, orgId, { actor: "system" })).toBe("passed");
    expect(raw.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 100, capture_method: "manual", confirm: true }),
      { idempotencyKey: `card-check:${subId(orgId)}` },
    );
    expect(raw.paymentIntents.cancel).toHaveBeenCalledTimes(1);
    expect(raw.paymentIntents.capture).not.toHaveBeenCalled();
    expect(raw.subscriptions.cancel).not.toHaveBeenCalled();
    const bill = await loadBilling(db, orgId);
    expect(bill!.card_checked_at).not.toBeNull();
    expect(bill!.status).toBe("trialing");
    expect((await loadOrgAccess(db, orgId)).access).toEqual({ open: true });
    expect(await audited(orgId, "billing.card_checked")).toBe(1);
    // Checked once: a second run does nothing.
    expect(await checkFreeMonthCard(db, stripe, orgId, { actor: "system" })).toBe("skipped");
  });

  it("a prepaid card is refused: no hold, nothing charged, the free month never starts", async () => {
    const { orgId } = await newOwner("Prepaid Pete");
    await freeMonth(orgId);
    const { stripe, raw } = fakeStripe(orgId, {
      funding: "prepaid",
      trialEndMs: Date.now() + 27 * DAY,
    });
    expect(await checkFreeMonthCard(db, stripe, orgId, { actor: "system" })).toBe("refused");
    expect(raw.paymentIntents.create).not.toHaveBeenCalled();
    expect(raw.invoices.create).not.toHaveBeenCalled();
    expect(raw.subscriptions.cancel).toHaveBeenCalledWith(
      subId(orgId),
      { invoice_now: false, prorate: false },
      { idempotencyKey: `card-refused:${subId(orgId)}` },
    );
    expect(raw.paymentMethods.detach).toHaveBeenCalledWith("pm_fm");
    const bill = await loadBilling(db, orgId);
    expect(bill).toMatchObject({
      stripe_subscription_id: null,
      status: null,
      card_refused_reason: "prepaid",
      card_refused_subscriptions: [subId(orgId)],
    });
    // Locked with "Start my free month" again, and another card gets the full free month.
    expect((await loadOrgAccess(db, orgId)).access).toEqual({ open: false, reason: "start" });
    expect(checkoutTrialDays(bill)).toBe(30);
    expect(await audited(orgId, "billing.card_refused")).toBe(1);

    // Stripe's own events for that subscription (the cancel, a late one) change nothing.
    const deleted = {
      id: `evt_${randomUUID()}`,
      created: Math.floor(Date.now() / 1000),
      type: "customer.subscription.deleted",
      data: { object: { ...trialSub(orgId, 0, Date.now() + 27 * DAY), status: "canceled" } },
    } as unknown as Stripe.Event;
    expect(await applyStripeEvent(db, deleted)).toBe("ignored: card refused for the free month");
    expect((await loadBilling(db, orgId))!.status).toBeNull();
  });
});

describe("top-ups", () => {
  it("Solo in its free month can buy 200 replies for $15, charged right away", async () => {
    const { orgId } = await newOwner("Busy Free Month Cafe");
    await freeMonth(orgId, { card_checked_at: new Date().toISOString() });
    const { stripe, raw } = fakeStripe(orgId, { trialEndMs: Date.now() + 20 * DAY });
    const r = await chargeTopUp(db, stripe, (await loadBilling(db, orgId))!, {
      automatic: false,
      idempotencyKey: `it-top-up:${orgId}`,
      actor: "it",
    });
    expect(r).toEqual({ ok: true, ref: `in_fm_${orgId.slice(0, 8)}` });
    expect(raw.invoices.pay).toHaveBeenCalledTimes(1);
    const { data } = await db.from("reply_top_ups").select("replies").eq("organization_id", orgId);
    expect(data).toEqual([{ replies: 200 }]);
  });

  it("Free never: refused before anything reaches Stripe", async () => {
    const { orgId } = await newOwner("Legacy Free Florist");
    await db.from("organizations").update({ free_plan: true }).eq("id", orgId);
    // A Free organization whose old trial ended: no live Solo or Team plan.
    await freeMonth(orgId, {
      status: "canceled",
      ended_at: new Date(Date.now() - 2 * DAY).toISOString(),
    });
    const { stripe, raw } = fakeStripe(orgId, { trialEndMs: Date.now() });
    const r = await chargeTopUp(db, stripe, (await loadBilling(db, orgId))!, {
      automatic: false,
      idempotencyKey: `it-top-up:${orgId}`,
      actor: "it",
    });
    expect(r).toEqual({ ok: false, reason: "no_plan" });
    expect(raw.subscriptions.retrieve).not.toHaveBeenCalled();
    expect(raw.invoices.create).not.toHaveBeenCalled();
    const { data } = await db.from("reply_top_ups").select("id").eq("organization_id", orgId);
    expect(data).toEqual([]);
  });
});
