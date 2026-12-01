import type Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./billing-store", () => ({ auditOrg: vi.fn(async () => undefined) }));
vi.mock("./stripe-client", () => ({ priceId: vi.fn(async () => "price_extra_monthly") }));

const {
  releaseCancelledFreeMonthExtras,
  changeFreeMonthExtras,
  freeMonthExtraCents,
  freeMonthExtraDone,
  freeMonthExtraNote,
} = await import("./free-month-extras");

// Extra accounts during the free month (Jason, 30 Nov): nothing charged now; the first bill gets
// the free days they were connected (at $10 a month as a daily rate: $10 × 12 ÷ 365 a day), then
// the normal $10 a month.

const DAY = 86_400_000;
const now = new Date("2027-01-10T15:00:00Z");

describe("freeMonthExtraCents", () => {
  it("is the daily rate of $10 a month for the free days left, to the cent", () => {
    // 10 × 12 ÷ 365 = $0.3288 a day.
    expect(freeMonthExtraCents({ from: now, until: new Date(now.getTime() + 22 * DAY) })).toBe(723);
    expect(freeMonthExtraCents({ from: now, until: new Date(now.getTime() + 28 * DAY) })).toBe(921);
    expect(freeMonthExtraCents({ from: now, until: new Date(now.getTime() + 1 * DAY) })).toBe(33);
  });

  it("counts part days (to the second, like Stripe), and nothing after the first charge", () => {
    expect(freeMonthExtraCents({ from: now, until: new Date(now.getTime() + DAY / 2) })).toBe(16);
    expect(freeMonthExtraCents({ from: now, until: now })).toBe(0);
    expect(freeMonthExtraCents({ from: now, until: new Date(now.getTime() - DAY) })).toBe(0);
  });
});

describe("the words", () => {
  it("say nothing is charged today, the real first-bill date and the monthly price after", () => {
    expect(freeMonthExtraNote("February 5")).toBe(
      "Nothing today. It goes on your first bill on February 5, for the free days you use it, then $10 a month.",
    );
    expect(freeMonthExtraDone(1, 723, "February 5")).toBe(
      "Added: one more platform. Nothing today: $7.23 for the free days left goes on your first bill on February 5, then $10 a month.",
    );
    expect(freeMonthExtraDone(-1, -723, "February 5")).toBe(
      "Removed one extra platform. $7.23 comes off your first bill on February 5.",
    );
    expect(freeMonthExtraDone(-1, 0, "February 5")).toBe("Removed one extra platform.");
  });
});

/** A fake Stripe: records calls, never reaches Stripe (CLAUDE.md rule 14). */
function fakeStripe(opts: { quantity?: number; status?: string; trialEnd: number }) {
  const calls: { method: string; args: unknown[] }[] = [];
  const sub = {
    id: "sub_1",
    status: opts.status ?? "trialing",
    customer: "cus_1",
    cancel_at_period_end: false,
    trial_end: opts.trialEnd,
    trial_start: opts.trialEnd - 28 * 86_400,
    metadata: { organization_id: "org_1" },
    items: {
      data: [
        {
          id: "si_plan",
          quantity: 1,
          current_period_end: opts.trialEnd,
          price: { lookup_key: "waggle_solo_monthly", unit_amount: 4900 },
        },
        ...(opts.quantity
          ? [
              {
                id: "si_extra",
                quantity: opts.quantity,
                current_period_end: opts.trialEnd,
                price: { lookup_key: "waggle_extra_account_monthly", unit_amount: 1000 },
              },
            ]
          : []),
      ],
    },
  };
  const stripe = {
    subscriptions: {
      retrieve: vi.fn(async (...args: unknown[]) => {
        calls.push({ method: "subscriptions.retrieve", args });
        return sub;
      }),
      update: vi.fn(async (...args: unknown[]) => {
        calls.push({ method: "subscriptions.update", args });
        return sub;
      }),
    },
    invoiceItems: {
      create: vi.fn(async (...args: unknown[]) => {
        calls.push({ method: "invoiceItems.create", args });
        return { id: "ii_1" };
      }),
      del: vi.fn(async (...args: unknown[]) => {
        calls.push({ method: "invoiceItems.del", args });
        return { id: "ii_1", deleted: true };
      }),
    },
    paymentIntents: { create: vi.fn() },
    invoices: { create: vi.fn(), pay: vi.fn() },
  };
  return { stripe: stripe as unknown as Stripe, raw: stripe, calls };
}

function fakeDb() {
  const updates: Record<string, unknown>[] = [];
  const db = {
    from: () => ({
      update: (row: Record<string, unknown>) => {
        updates.push(row);
        return { eq: async () => ({ error: null }) };
      },
    }),
  };
  return { db: db as never, updates };
}

const bill = (trialExtraCents = 0) =>
  ({
    organization_id: "org_1",
    stripe_customer_id: "cus_1",
    stripe_subscription_id: "sub_1",
    status: "trialing",
    billing_interval: "month",
    trial_extra_cents: trialExtraCents,
  }) as never;

describe("changeFreeMonthExtras", () => {
  const trialEnd = Math.floor(now.getTime() / 1000) + 22 * 86_400;

  it("a 4th account: quantity up with no proration, a pending item for the first bill, nothing charged now", async () => {
    const { stripe, raw, calls } = fakeStripe({ trialEnd });
    const { db, updates } = fakeDb();
    const r = await changeFreeMonthExtras(db, stripe, bill(), {
      delta: 1,
      now,
      key: "k1",
      actor: "u1",
    });
    expect(r).toMatchObject({ ok: true, next: 1, cents: 723 });
    const item = calls.find((c) => c.method === "invoiceItems.create")!;
    expect(item.args[0]).toMatchObject({
      customer: "cus_1",
      subscription: "sub_1",
      amount: 723,
      currency: "usd",
      period: { start: Math.floor(now.getTime() / 1000), end: trialEnd },
      metadata: { kind: "free_month_extra_account", organization_id: "org_1" },
    });
    expect(item.args[1]).toEqual({ idempotencyKey: "k1:item" });
    const upd = calls.find((c) => c.method === "subscriptions.update")!;
    expect(upd.args[1]).toEqual({
      items: [{ price: "price_extra_monthly", quantity: 1 }],
      proration_behavior: "none",
    });
    // The item is made first, so a failed quantity change never leaves an account unbilled.
    expect(calls.map((c) => c.method)).toEqual([
      "subscriptions.retrieve",
      "invoiceItems.create",
      "subscriptions.update",
    ]);
    // Nothing is charged during the free month.
    expect(raw.paymentIntents.create).not.toHaveBeenCalled();
    expect(raw.invoices.create).not.toHaveBeenCalled();
    expect(raw.invoices.pay).not.toHaveBeenCalled();
    expect(updates[0]).toMatchObject({ trial_extra_cents: 723 });
  });

  it("removing one gives back the free days left, never more than was added", async () => {
    const { stripe, calls } = fakeStripe({ trialEnd, quantity: 1 });
    const { db, updates } = fakeDb();
    const r = await changeFreeMonthExtras(db, stripe, bill(500), {
      delta: -1,
      now,
      key: "k2",
      actor: "u1",
    });
    expect(r).toMatchObject({ ok: true, next: 0, cents: -500 });
    expect(calls.find((c) => c.method === "invoiceItems.create")!.args[0]).toMatchObject({
      amount: -500,
    });
    expect(calls.find((c) => c.method === "subscriptions.update")!.args[1]).toEqual({
      items: [{ id: "si_extra", deleted: true }],
      proration_behavior: "none",
    });
    expect(updates[0]).toMatchObject({ trial_extra_cents: 0 });
  });

  it("a failed quantity change takes the pending item back off", async () => {
    const { stripe, raw } = fakeStripe({ trialEnd });
    raw.subscriptions.update.mockRejectedValueOnce(new Error("down"));
    const { db, updates } = fakeDb();
    await expect(
      changeFreeMonthExtras(db, stripe, bill(), { delta: 1, now, key: "k3", actor: "u1" }),
    ).resolves.toEqual({ ok: false, reason: "unavailable" });
    expect(raw.invoiceItems.del).toHaveBeenCalledWith("ii_1");
    expect(updates).toEqual([]);
  });

  it("not in a free month any more: tells the caller to use the paid way", async () => {
    const { stripe, raw } = fakeStripe({ trialEnd, status: "active" });
    const { db } = fakeDb();
    await expect(
      changeFreeMonthExtras(db, stripe, bill(), { delta: 1, now, key: "k4", actor: "u1" }),
    ).resolves.toEqual({ ok: false, reason: "not_trialing" });
    expect(raw.invoiceItems.create).not.toHaveBeenCalled();
  });

  it("nothing to remove", async () => {
    const { stripe } = fakeStripe({ trialEnd });
    const { db } = fakeDb();
    await expect(
      changeFreeMonthExtras(db, stripe, bill(), { delta: -1, now, key: "k5", actor: "u1" }),
    ).resolves.toEqual({ ok: false, reason: "none_to_remove" });
  });
});

describe("releaseCancelledFreeMonthExtras", () => {
  it("a free month cancelled with extras waiting: only Waggle's pending items are deleted, never billed", async () => {
    const updates: Record<string, unknown>[] = [];
    const db = {
      from: () => ({
        select: () => ({
          in: () => ({
            neq: () => ({
              limit: async () => ({
                data: [
                  { organization_id: "org_1", stripe_customer_id: "cus_1", trial_extra_cents: 723 },
                ],
                error: null,
              }),
            }),
          }),
        }),
        update: (row: Record<string, unknown>) => {
          updates.push(row);
          return { eq: async () => ({ error: null }) };
        },
      }),
    };
    const del = vi.fn(async () => ({ deleted: true }));
    const list = vi.fn(async () => ({
      data: [
        { id: "ii_ours", metadata: { kind: "free_month_extra_account", organization_id: "org_1" } },
        { id: "ii_other", metadata: { kind: "usage_at_cost", organization_id: "org_1" } },
      ],
    }));
    const stripe = { invoiceItems: { list, del } } as unknown as Stripe;
    await expect(
      releaseCancelledFreeMonthExtras({ db: db as never, stripe, shouldContinue: () => true }),
    ).resolves.toEqual({ released: 1 });
    expect(list).toHaveBeenCalledWith({ customer: "cus_1", pending: true, limit: 100 });
    expect(del).toHaveBeenCalledTimes(1);
    expect(del).toHaveBeenCalledWith("ii_ours");
    expect(updates[0]).toMatchObject({ trial_extra_cents: 0 });
  });
});
