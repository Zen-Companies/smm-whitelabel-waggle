import type Stripe from "stripe";
import { afterAll, beforeEach, describe, expect, inject, it, vi } from "vitest";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// No extra replies during the free month (decided by Febron, 30 Nov), against local Supabase.
// Stripe is a fake handed to the code (and to the Server Actions through a mocked client): no
// real calls (CLAUDE.md rule 14). Running out in the free month starts the plan now instead; once
// the plan is paid, top-ups work as before.

const fake = vi.hoisted(() => ({
  stripe: null as unknown,
  userId: "",
}));

vi.mock("@/features/billing/stripe-client", async (orig) => ({
  ...(await orig<typeof import("@/features/billing/stripe-client")>()),
  getStripe: () => fake.stripe,
}));
vi.mock("@/lib/supabase/server", () => ({
  getCurrentUser: async () => ({ id: fake.userId }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const { chargeTopUp, tryAutoTopUp } = await import("@/features/billing/auto-top-up");
const { loadBilling } = await import("@/features/billing/billing-store");
const { buyTopUpNow, setAutoTopUp } = await import("@/features/billing/plan-actions");
const { FREE_MONTH_NO_TOP_UPS } = await import("@/features/billing/subscription");

const db = serviceClient();
const userIds: string[] = [];
const tenantIds: string[] = [];
const orgIds: string[] = [];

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
  return { userId: data.user.id, orgId };
}

async function bill(orgId: string, status: string, autoTopUp = false) {
  const { error } = await db.from("org_billing").upsert(
    {
      organization_id: orgId,
      stripe_customer_id: `cus_it_${orgId.slice(0, 8)}`,
      stripe_subscription_id: `sub_it_${orgId.slice(0, 8)}`,
      plan: "solo",
      status,
      trial_days: 30,
      trial_ends_at: new Date(Date.now() + 20 * 86_400_000).toISOString(),
      auto_top_up: autoTopUp,
    },
    { onConflict: "organization_id" },
  );
  if (error) throw error;
}

/** A fake Stripe that pays a top-up invoice; every call is a spy. */
function fakeStripe(ref: string) {
  return {
    subscriptions: { retrieve: vi.fn(async () => ({ default_payment_method: "pm_it" })) },
    customers: { retrieve: vi.fn(async () => ({ invoice_settings: {} })) },
    prices: { list: vi.fn(async () => ({ data: [{ id: "price_top_up" }] })) },
    invoices: {
      create: vi.fn(async () => ({ id: ref })),
      retrieve: vi.fn(async () => ({ id: ref, status: "draft", lines: { data: [] } })),
      finalizeInvoice: vi.fn(async () => ({ id: ref, status: "open" })),
      pay: vi.fn(async () => ({ id: ref, status: "paid" })),
      voidInvoice: vi.fn(async () => ({})),
    },
    invoiceItems: { create: vi.fn(async () => ({})) },
  };
}

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

const topUpRows = async (orgId: string) =>
  (await db.from("reply_top_ups").select("id").eq("organization_id", orgId)).data ?? [];

beforeEach(() => {
  process.env.STRIPE_SECRET_KEY ??= "sk_test_integration_never_used";
  // The Server Actions use the app's own service client.
  process.env.NEXT_PUBLIC_SUPABASE_URL = inject("supabaseUrl");
  process.env.SUPABASE_SERVICE_ROLE_KEY = inject("supabaseServiceKey");
});

afterAll(async () => {
  for (const id of orgIds) await db.from("reply_top_ups").delete().eq("organization_id", id);
  for (const id of tenantIds) await db.from("tenants").delete().eq("id", id);
  for (const id of orgIds) await db.from("organizations").delete().eq("id", id);
  for (const id of userIds) await db.auth.admin.deleteUser(id);
});

describe("the free month buys no extra replies", () => {
  it("one click is refused in place, audited, and Stripe is never called", async () => {
    const { orgId, userId } = await newOwner("Harbour Bean");
    await bill(orgId, "trialing");
    const stripe = fakeStripe(`in_it_${orgId.slice(0, 8)}_a`);
    fake.stripe = stripe;
    fake.userId = userId;

    const r = await buyTopUpNow({}, form({ orgId, nonce: crypto.randomUUID() }));
    expect(r).toEqual({ error: FREE_MONTH_NO_TOP_UPS });
    expect(stripe.invoices.create).not.toHaveBeenCalled();
    expect(await topUpRows(orgId)).toHaveLength(0);
    const audit = await db
      .from("audit_log")
      .select("action, details")
      .eq("action", "billing.top_up_refused_free_month")
      .contains("details", { orgId });
    expect(audit.data).toHaveLength(1);

    // Even a direct charge refuses a trialing subscription.
    const bill0 = (await loadBilling(db, orgId))!;
    expect(
      await chargeTopUp(db, stripe as unknown as Stripe, bill0, {
        automatic: false,
        idempotencyKey: "k",
        actor: userId,
      }),
    ).toEqual({ ok: false, reason: "free_month" });
    expect(stripe.subscriptions.retrieve).not.toHaveBeenCalled();
  });

  it("automatic top-up can't be turned on, and never charges a free month that had it on", async () => {
    const { orgId, userId } = await newOwner("Corner Bakery");
    await bill(orgId, "trialing");
    const stripe = fakeStripe(`in_it_${orgId.slice(0, 8)}_b`);
    fake.stripe = stripe;
    fake.userId = userId;

    expect(await setAutoTopUp({}, form({ orgId, on: "1" }))).toEqual({
      error: FREE_MONTH_NO_TOP_UPS,
    });
    expect((await loadBilling(db, orgId))!.auto_top_up).toBe(false);

    // Turned on before (on 18 Nov's rules): still never charged while trialing.
    await bill(orgId, "trialing", true);
    expect(await tryAutoTopUp(db, orgId, new Date(), 300)).toBe(false);
    expect(stripe.invoices.create).not.toHaveBeenCalled();
    // Turning it off always works.
    expect(await setAutoTopUp({}, form({ orgId, on: "0" }))).toEqual({
      done: "Automatic top-up is off.",
    });
  });

  it("once the plan is paid, 200 for $15 works as before", async () => {
    const { orgId, userId } = await newOwner("Dockside Diner");
    await bill(orgId, "trialing");
    fake.userId = userId;
    // "Start Solo now · $49" ended the free days (end-trial.ts; tested in no-free-plan): active.
    await bill(orgId, "active");
    const stripe = fakeStripe(`in_it_${orgId.slice(0, 8)}_c`);
    fake.stripe = stripe;

    const r = await buyTopUpNow({}, form({ orgId, nonce: crypto.randomUUID() }));
    expect(r.done).toMatch(/200 more replies added/);
    expect(stripe.invoices.pay).toHaveBeenCalledTimes(1);
    expect(await topUpRows(orgId)).toHaveLength(1);
  });
});
