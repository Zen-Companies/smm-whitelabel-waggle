import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import type { SocialProvider } from "@/lib/social/types";
import type { ServiceClient } from "@/lib/supabase/service";

// TestFi (review fix, 16 Dec): a plan started with a free-forever code is a tester's, so its
// usage at cost is never charged (we absorb it), and its days are marked charged so a later paid
// plan doesn't pick them up. Any other plan is charged as before. Mocked database and Stripe.

const auditOrg = vi.fn(async () => undefined);
vi.mock("./billing-store", () => ({ auditOrg: (...a: unknown[]) => auditOrg(...(a as [])) }));

const { chargeUsageAtCost } = await import("./usage-charges");

const row = {
  id: "uc_1",
  organization_id: "org-1",
  kind: "invoice",
  stripe_invoice_id: "in_renewal",
  period_start: "2026-11-16T00:00:00Z",
  period_end: "2026-12-16T00:00:00Z",
  created_at: new Date().toISOString(),
  lines: null,
};

function fakeDb() {
  const updates: { table: string; row: Record<string, unknown> }[] = [];
  const through: Record<string, unknown>[] = [];
  const read: Record<string, unknown> = {
    usage_charges: [row],
    tenants: [{ id: "tenant-1", name: "Harbour Bean Café", zernio_profile_id: "prof_1" }],
    usage_charged_through: [],
  };
  const from = (table: string) => {
    const q: Record<string, unknown> = {};
    const self = () => q;
    Object.assign(q, {
      select: self,
      eq: self,
      order: self,
      not: self,
      in: self,
      limit: () => Promise.resolve({ data: read[table] ?? [], error: null }),
      maybeSingle: () =>
        Promise.resolve({
          data: {
            stripe_customer_id: "cus_1",
            current_period_end: "2027-01-16T00:00:00Z",
            stripe_subscription_id: "sub_1",
          },
          error: null,
        }),
      update: (r: Record<string, unknown>) => {
        updates.push({ table, row: r });
        return { eq: () => Promise.resolve({ error: null }) };
      },
      upsert: (r: Record<string, unknown>) => {
        if (table === "usage_charged_through") through.push(r);
        return Promise.resolve({ error: null });
      },
      then: (resolve: (v: unknown) => unknown) => resolve({ data: read[table] ?? [], error: null }),
    });
    return q;
  };
  return { client: { from } as unknown as ServiceClient, updates, through };
}

function fakeStripe(metadata: Record<string, string>) {
  const itemCreate = vi.fn(async () => ({ id: "ii_1" }));
  const invoiceCreate = vi.fn(async () => ({ id: "in_own", status: "draft" }));
  const stripe = {
    subscriptions: { retrieve: vi.fn(async () => ({ id: "sub_1", metadata })) },
    invoices: {
      retrieve: async (id: string) => ({ id, status: "draft" }),
      create: invoiceCreate,
      finalizeInvoice: async (id: string) => ({ id, status: "open" }),
      pay: async (id: string) => ({ id }),
    },
    invoiceItems: { create: itemCreate, list: async () => ({ data: [] }) },
  } as unknown as Stripe;
  return { stripe, itemCreate, invoiceCreate };
}

function fakeSocial() {
  const getUsageCost = vi.fn(async () => ({ accounts: 6, xApi: 3.4, sms: 1.1, total: 10.5 }));
  return { social: { getUsageCost } as unknown as SocialProvider, getUsageCost };
}

describe("chargeUsageAtCost: a free-forever code's plan (TestFi, review fix 16 Dec)", () => {
  it("charges a tester nothing, and marks the days charged", async () => {
    const db = fakeDb();
    const s = fakeStripe({ organization_id: "org-1", free_code: "promo_1" });
    const z = fakeSocial();
    const result = await chargeUsageAtCost({
      db: db.client,
      stripe: s.stripe,
      social: () => z.social,
    });
    expect(result).toEqual({ added: 0, none: 1 });
    expect(z.getUsageCost).not.toHaveBeenCalled();
    expect(s.itemCreate).not.toHaveBeenCalled();
    expect(s.invoiceCreate).not.toHaveBeenCalled();
    expect(db.updates).toContainEqual({
      table: "usage_charges",
      row: expect.objectContaining({ status: "none", amount_cents: 0 }),
    });
    // The renewal's last day (the day before the period ends): a later paid plan starts after it.
    expect(db.through).toEqual([
      expect.objectContaining({ tenant_id: "tenant-1", through: "2026-12-15" }),
    ]);
  });

  it("still charges any other plan", async () => {
    const db = fakeDb();
    const s = fakeStripe({ organization_id: "org-1" });
    const z = fakeSocial();
    const result = await chargeUsageAtCost({
      db: db.client,
      stripe: s.stripe,
      social: () => z.social,
    });
    expect(result).toEqual({ added: 1, none: 0 });
    expect(z.getUsageCost).toHaveBeenCalled();
    expect(s.itemCreate).toHaveBeenCalledWith(
      expect.objectContaining({ invoice: "in_renewal", customer: "cus_1" }),
      expect.anything(),
    );
  });
});
