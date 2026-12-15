import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type Stripe from "stripe";
import { applyStripeEvent } from "@/features/billing/billing-store";
import { chargeUsageAtCost, queueYearlyMonths } from "@/features/billing/usage-charges";
import { MockSocialProvider } from "@/lib/social/mock";
import { anonClient, serviceClient, uniqueEmail } from "./helpers";

// Usage at cost (design "Every Zernio platform", approved 18 Nov): a renewal invoice in draft
// gets one line per business with its pay-per-use, once; a finalized invoice gets nothing.
// Zernio is the mock (X $3.40, texts $1.10 per profile); Stripe is a recording fake.
const db = serviceClient();
const social = new MockSocialProvider();
const userIds: string[] = [];
const tenantIds: string[] = [];
let orgId: string;
const customer = `cus_test_${Date.now()}`;

type Item = {
  invoice: string;
  amount: number;
  description: string;
  key: string;
  metadata: Record<string, string>;
};

function fakeStripe(status: "draft" | "open", opts: { failItems?: number } = {}) {
  let failItems = opts.failItems ?? 0;
  const items: Item[] = [];
  const seen = new Set<string>();
  const own = new Map<string, { id: string; status: string; description: string }>();
  const paid: string[] = [];
  const stripe = {
    // A paying plan, not a free-forever code's (TestFi, 16 Dec: those are never charged).
    subscriptions: { retrieve: async (id: string) => ({ id, metadata: {} }) },
    invoices: {
      retrieve: async (id: string) => own.get(id) ?? { id, status },
      create: async (body: { description: string }, opts: { idempotencyKey: string }) => {
        const id = `in_own_${opts.idempotencyKey}`;
        if (!own.has(id)) own.set(id, { id, status: "draft", description: body.description });
        return own.get(id);
      },
      finalizeInvoice: async (id: string) => {
        own.get(id)!.status = "open";
        return own.get(id);
      },
      pay: async (id: string) => {
        paid.push(id);
        return own.get(id);
      },
    },
    invoiceItems: {
      create: async (
        body: {
          invoice: string;
          amount: number;
          description: string;
          metadata: Record<string, string>;
        },
        opts: { idempotencyKey: string },
      ) => {
        if (failItems > 0) {
          failItems--;
          throw new Error("stripe is down");
        }
        if (!seen.has(opts.idempotencyKey)) {
          seen.add(opts.idempotencyKey);
          items.push({ ...body, key: opts.idempotencyKey });
        }
        return { id: `ii_${items.length}` };
      },
      list: async () => ({
        data: items.map((i) => ({
          invoice: i.invoice,
          metadata: (i as unknown as { metadata: Record<string, string> }).metadata,
        })),
      }),
    },
  } as unknown as Stripe;
  return { stripe, items, own, paid };
}

const invoiceCreated = (id: string, start: number, end: number) =>
  ({
    id: `evt_${id}`,
    type: "invoice.created",
    created: Math.floor(Date.now() / 1000),
    data: {
      object: {
        id,
        customer,
        billing_reason: "subscription_cycle",
        status: "draft",
        period_start: start,
        period_end: end,
        metadata: {},
      },
    },
  }) as unknown as Stripe.Event;

beforeAll(async () => {
  const { data } = await anonClient().auth.signUp({
    email: uniqueEmail(),
    password: "password123",
  });
  userIds.push(data.user!.id);
  const { data: rows } = await db.rpc("create_owner_tenant", {
    p_user_id: data.user!.id,
    p_name: "Harbour Bean Café",
  });
  const tenantId = rows![0].tenant_id;
  tenantIds.push(tenantId);
  await db.from("tenants").update({ zernio_profile_id: "prof_usage_test" }).eq("id", tenantId);
  const { data: t } = await db
    .from("tenants")
    .select("organization_id")
    .eq("id", tenantId)
    .single();
  orgId = t!.organization_id!;
  await db.from("org_billing").upsert({ organization_id: orgId, stripe_customer_id: customer });
});

afterAll(async () => {
  await db.from("usage_charges").delete().eq("organization_id", orgId);
  await db.from("org_billing").delete().eq("organization_id", orgId);
  for (const id of tenantIds) await db.from("tenants").delete().eq("id", id);
  for (const id of userIds) await db.auth.admin.deleteUser(id);
});

describe("usage at cost on the renewal invoice", () => {
  it("queues the draft renewal, adds one line per business once, at cost", async () => {
    const start = Math.floor(Date.UTC(2026, 10, 12) / 1000);
    const end = Math.floor(Date.UTC(2026, 11, 12) / 1000);
    const said = await applyStripeEvent(db, invoiceCreated("in_usage_1", start, end));
    expect(said).toContain("queued");
    // A retried webhook queues nothing new.
    await applyStripeEvent(db, invoiceCreated("in_usage_1", start, end));

    const { stripe, items } = fakeStripe("draft");
    const r1 = await chargeUsageAtCost({ db, stripe, social: () => social });
    expect(r1.added).toBe(1);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ invoice: "in_usage_1", amount: 450 });
    expect(items[0]!.description).toBe(
      "Usage at cost, Harbour Bean Café, Nov 12 – Dec 11: X $3.40, texts $1.10",
    );

    const r2 = await chargeUsageAtCost({ db, stripe, social: () => social });
    expect(r2.added).toBe(0);
    expect(items).toHaveLength(1);
    const { data: row } = await db
      .from("usage_charges")
      .select("status, amount_cents")
      .eq("stripe_invoice_id", "in_usage_1")
      .single();
    expect(row).toEqual({ status: "added", amount_cents: 450 });
  });

  it("an invoice Stripe already finalized gets its own invoice, charged once (T89 A2)", async () => {
    const start = Math.floor(Date.UTC(2026, 11, 12) / 1000);
    const end = Math.floor(Date.UTC(2027, 0, 12) / 1000);
    await applyStripeEvent(db, invoiceCreated("in_usage_2", start, end));
    const { stripe, items, own, paid } = fakeStripe("open");
    const r = await chargeUsageAtCost({ db, stripe, social: () => social });
    expect(r.added).toBe(1);
    expect(items).toHaveLength(1);
    expect(items[0]!.invoice).not.toBe("in_usage_2");
    expect([...own.values()][0]!.description).toBe("Usage at cost for your last billing period");
    expect(paid).toHaveLength(1);
    await chargeUsageAtCost({ db, stripe, social: () => social });
    expect(items).toHaveLength(1);
    expect(paid).toHaveLength(1);
  });

  it("ignores invoices that aren't renewals", async () => {
    const event = invoiceCreated("in_usage_3", 1, 2);
    (event.data.object as { billing_reason: string }).billing_reason = "subscription_create";
    expect(await applyStripeEvent(db, event)).toBe("ignored");
  });
});

const subscriptionDeleted = (over: Record<string, unknown>) =>
  ({
    id: `evt_del_${Math.random()}`,
    type: "customer.subscription.deleted",
    created: Math.floor(Date.now() / 1000),
    data: {
      object: {
        id: `sub_del_${Math.random()}`,
        status: "canceled",
        customer,
        cancel_at_period_end: false,
        cancel_at: null,
        trial_start: null,
        trial_end: null,
        metadata: { organization_id: orgId },
        items: {
          data: [
            {
              quantity: 1,
              current_period_start: Math.floor(Date.UTC(2027, 1, 12) / 1000),
              current_period_end: Math.floor(Date.UTC(2027, 2, 12) / 1000),
              price: { lookup_key: "waggle_solo_monthly" },
            },
          ],
        },
        ...over,
      },
    },
  }) as unknown as Stripe.Event;

describe("usage at cost when a paid plan ends (T89 A1)", () => {
  it("charges everything since the last charge, up to the cancel, on its own invoice", async () => {
    await applyStripeEvent(
      db,
      subscriptionDeleted({ ended_at: Math.floor(Date.UTC(2027, 1, 20) / 1000) }),
    );
    const { data: row } = await db
      .from("usage_charges")
      .select("kind, period_start, period_end")
      .eq("organization_id", orgId)
      .eq("kind", "final")
      .single();
    expect(row).toEqual({
      kind: "final",
      period_start: "2027-02-12T00:00:00+00:00",
      period_end: "2027-02-20T00:00:00+00:00",
    });
    const { stripe, items, own, paid } = fakeStripe("draft");
    const r = await chargeUsageAtCost({ db, stripe, social: () => social });
    expect(r.added).toBe(1);
    expect(items[0]).toMatchObject({ amount: 450 });
    // Charged through Jan 11 (the finalized renewal); nothing charged Jan 12 – Feb 11 (no renewal
    // in this test), so the final charge covers it too, up to the day before it ended at midnight.
    expect(items[0]!.description).toContain("Jan 12 – Feb 19");
    expect([...own.values()][0]!.description).toBe("Usage at cost since your last bill");
    expect(paid).toHaveLength(1);
  });
});

describe("usage at cost every month on a yearly plan (T89 A3)", () => {
  it("charges the latest month with everything since the last charge, then the renewal", async () => {
    await db.from("usage_charges").delete().eq("organization_id", orgId);
    await db.from("usage_charged_through").delete().in("tenant_id", tenantIds);
    await db
      .from("org_billing")
      .update({
        billing_interval: "year",
        status: "active",
        current_period_end: "2027-06-01T00:00:00Z",
      })
      .eq("organization_id", orgId);
    // Two months in: one row, never a burst of one charge per month.
    expect(await queueYearlyMonths(db, new Date("2026-08-15T00:00:00Z"))).toBe(1);
    expect(await queueYearlyMonths(db, new Date("2026-08-15T00:00:00Z"))).toBe(0);
    const { stripe, items } = fakeStripe("draft");
    const r = await chargeUsageAtCost({ db, stripe, social: () => social });
    expect(r.added).toBe(1);
    expect(items).toHaveLength(1);
    expect(items[0]!.description).toContain("Jun 1 – Jul 31");

    // Ten months later: the latest month's charge covers everything since, once.
    await queueYearlyMonths(db, new Date("2027-05-15T00:00:00Z"));
    await chargeUsageAtCost({ db, stripe, social: () => social });
    expect(items.at(-1)!.description).toContain("Aug 1 – Apr 30");
    await applyStripeEvent(
      db,
      invoiceCreated(
        "in_usage_year",
        Math.floor(Date.UTC(2026, 5, 1) / 1000),
        Math.floor(Date.UTC(2027, 5, 1) / 1000),
      ),
    );
    await chargeUsageAtCost({ db, stripe, social: () => social });
    const last = items.at(-1)!;
    expect(last.invoice).toBe("in_usage_year");
    expect(last.description).toContain("May 1 – May 31");
    expect(items).toHaveLength(3);
  });
});

describe("usage at cost when Stripe fails (charged through, 14 Dec)", () => {
  const through = async () =>
    (
      await db
        .from("usage_charged_through")
        .select("through")
        .eq("tenant_id", tenantIds[0]!)
        .maybeSingle()
    ).data?.through ?? null;

  it("a retry charges the same days and amount, once", async () => {
    await db.from("usage_charges").delete().eq("organization_id", orgId);
    await db
      .from("usage_charged_through")
      .upsert({ tenant_id: tenantIds[0]!, through: "2027-07-11" });
    await applyStripeEvent(
      db,
      invoiceCreated(
        "in_usage_retry",
        Math.floor(Date.UTC(2027, 6, 12, 8) / 1000),
        Math.floor(Date.UTC(2027, 7, 12, 8) / 1000),
      ),
    );
    const { stripe, items } = fakeStripe("draft", { failItems: 1 });
    const r1 = await chargeUsageAtCost({ db, stripe, social: () => social });
    expect(r1.added).toBe(0);
    expect(await through()).toBe("2027-08-11");
    const r2 = await chargeUsageAtCost({ db, stripe, social: () => social });
    expect(r2.added).toBe(1);
    expect(items).toHaveLength(1);
    // Renewals at 08:00 on the 12th: Jul 12 – Aug 11. Aug 12 belongs to the next one.
    expect(items[0]!.description).toContain("Jul 12 – Aug 11");
  });

  it("after 20 hours of failing, gives the days back so the next charge covers them", async () => {
    await db.from("usage_charges").delete().eq("organization_id", orgId);
    await db
      .from("usage_charged_through")
      .upsert({ tenant_id: tenantIds[0]!, through: "2027-08-11" });
    await applyStripeEvent(
      db,
      invoiceCreated(
        "in_usage_fail",
        Math.floor(Date.UTC(2027, 7, 12, 8) / 1000),
        Math.floor(Date.UTC(2027, 8, 12, 8) / 1000),
      ),
    );
    const { stripe } = fakeStripe("draft", { failItems: 1 });
    await chargeUsageAtCost({ db, stripe, social: () => social });
    expect(await through()).toBe("2027-09-11");
    await db
      .from("usage_charges")
      .update({ created_at: new Date(Date.now() - 21 * 60 * 60_000).toISOString() })
      .eq("stripe_invoice_id", "in_usage_fail");
    const failing = fakeStripe("draft", { failItems: 5 });
    await chargeUsageAtCost({ db, stripe: failing.stripe, social: () => social });
    const { data: row } = await db
      .from("usage_charges")
      .select("status")
      .eq("stripe_invoice_id", "in_usage_fail")
      .single();
    expect(row!.status).toBe("failed");
    expect(await through()).toBe("2027-08-11");
  });
});
