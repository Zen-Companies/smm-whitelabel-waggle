import type Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const store = vi.hoisted(() => ({
  loadBilling: vi.fn(),
  auditOrg: vi.fn(async () => undefined),
}));
vi.mock("./billing-store", () => store);

const { CARD_CHECK_CENTS, CARD_REFUSED_LINE, checkFreeMonthCard, fundingRefusal } =
  await import("./card-check");

// The card check at the start of the free month (Jason, 30 Nov): no prepaid cards, and a $1
// hold that is released right away. A refused card never starts the free month and is never
// charged.

describe("fundingRefusal", () => {
  it("refuses prepaid cards, and a free month without a card", () => {
    expect(fundingRefusal({ type: "card", card: { funding: "prepaid" } })).toBe("prepaid");
    expect(fundingRefusal(null)).toBe("no_card");
  });

  it("lets credit, debit and unknown-funding cards (and other ways to pay) go on to the hold", () => {
    expect(fundingRefusal({ type: "card", card: { funding: "credit" } })).toBeNull();
    expect(fundingRefusal({ type: "card", card: { funding: "debit" } })).toBeNull();
    expect(fundingRefusal({ type: "card", card: { funding: "unknown" } })).toBeNull();
    expect(fundingRefusal({ type: "link" })).toBeNull();
  });

  it("the words in place, and the hold is $1", () => {
    expect(CARD_REFUSED_LINE).toBe(
      "This card can’t be used for the free month. Please use a debit or credit card.",
    );
    expect(CARD_CHECK_CENTS).toBe(100);
  });
});

function fakeStripe(opts: {
  funding?: string;
  confirm?: "requires_capture" | "requires_action" | { type: string; code?: string } | "down";
  pm?: boolean;
  /** Another way to pay than a card ("us_bank_account", "cashapp"). */
  type?: string;
}) {
  const pm =
    opts.pm === false
      ? null
      : opts.type
        ? { id: "pm_1", type: opts.type }
        : { id: "pm_1", type: "card", card: { funding: opts.funding ?? "credit" } };
  const raw = {
    subscriptions: {
      retrieve: vi.fn(async () => ({
        id: "sub_1",
        status: "trialing",
        customer: "cus_1",
        default_payment_method: pm,
      })),
      cancel: vi.fn(async () => ({ id: "sub_1", status: "canceled" })),
    },
    customers: {
      retrieve: vi.fn(async () => ({
        id: "cus_1",
        invoice_settings: { default_payment_method: null },
      })),
    },
    paymentIntents: {
      create: vi.fn(async () => {
        const c = opts.confirm ?? "requires_capture";
        if (c === "down") throw Object.assign(new Error("down"), { type: "StripeConnectionError" });
        if (typeof c === "object") throw Object.assign(new Error("card"), c);
        return { id: "pi_1", status: c };
      }),
      cancel: vi.fn(async () => ({ id: "pi_1", status: "canceled" })),
      capture: vi.fn(),
    },
    paymentMethods: { detach: vi.fn(async () => ({ id: "pm_1" })) },
    invoices: { create: vi.fn(), pay: vi.fn() },
  };
  return { stripe: raw as unknown as Stripe, raw };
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

const trialing = {
  organization_id: "org_1",
  stripe_customer_id: "cus_1",
  stripe_subscription_id: "sub_1",
  status: "trialing",
  card_checked_at: null,
  card_refused_subscriptions: [],
};

describe("checkFreeMonthCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.loadBilling.mockResolvedValue(trialing);
  });

  it("a credit or debit card: a $1 hold (authorize only) is placed and released, never captured", async () => {
    const { stripe, raw } = fakeStripe({});
    const { db, updates } = fakeDb();
    await expect(checkFreeMonthCard(db, stripe, "org_1", { actor: "u1" })).resolves.toBe("passed");
    expect(raw.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 100,
        currency: "usd",
        customer: "cus_1",
        payment_method: "pm_1",
        automatic_payment_methods: { enabled: true, allow_redirects: "never" },
        capture_method: "manual",
        confirm: true,
        off_session: true,
        metadata: expect.objectContaining({ kind: "card_check", organization_id: "org_1" }),
      }),
      { idempotencyKey: "card-check:sub_1" },
    );
    expect(raw.paymentIntents.cancel).toHaveBeenCalledWith("pi_1", undefined, {
      idempotencyKey: "card-check-release:sub_1",
    });
    expect(raw.paymentIntents.capture).not.toHaveBeenCalled();
    expect(raw.subscriptions.cancel).not.toHaveBeenCalled();
    expect(updates[0]).toMatchObject({ card_refused_at: null, card_refused_reason: null });
    expect(typeof updates[0]!.card_checked_at).toBe("string");
    expect(store.auditOrg).toHaveBeenCalledWith(db, "org_1", "billing.card_checked", "u1", {
      subscription: "sub_1",
      funding: "credit",
    });
  });

  it("another way to pay (a bank account, Cash App): passes without the $1 hold (3 Dec)", async () => {
    const { stripe, raw } = fakeStripe({ type: "us_bank_account" });
    const { db } = fakeDb();
    await expect(checkFreeMonthCard(db, stripe, "org_1", { actor: "u1" })).resolves.toBe("passed");
    expect(raw.paymentIntents.create).not.toHaveBeenCalled();
    expect(raw.subscriptions.cancel).not.toHaveBeenCalled();
    expect(store.auditOrg).toHaveBeenCalledWith(db, "org_1", "billing.card_checked", "u1", {
      subscription: "sub_1",
      funding: "us_bank_account",
    });
  });

  it("a prepaid card: no hold, the free month is cancelled at once (nothing invoiced) and the card removed", async () => {
    const { stripe, raw } = fakeStripe({ funding: "prepaid" });
    const { db, updates } = fakeDb();
    await expect(checkFreeMonthCard(db, stripe, "org_1", { actor: "u1" })).resolves.toBe("refused");
    expect(raw.paymentIntents.create).not.toHaveBeenCalled();
    expect(raw.subscriptions.cancel).toHaveBeenCalledWith(
      "sub_1",
      { invoice_now: false, prorate: false },
      { idempotencyKey: "card-refused:sub_1" },
    );
    expect(raw.paymentMethods.detach).toHaveBeenCalledWith("pm_1");
    expect(raw.invoices.create).not.toHaveBeenCalled();
    expect(raw.invoices.pay).not.toHaveBeenCalled();
    // As if it never started: a new card can start the free month again.
    expect(updates[0]).toMatchObject({
      stripe_subscription_id: null,
      status: null,
      plan: null,
      trial_ends_at: null,
      card_checked_at: null,
      card_refused_reason: "prepaid",
      card_refused_subscriptions: ["sub_1"],
    });
    expect(store.auditOrg).toHaveBeenCalledWith(db, "org_1", "billing.card_refused", "u1", {
      subscription: "sub_1",
      reason: "prepaid",
    });
  });

  it("the $1 hold declined: refused the same way", async () => {
    const { stripe, raw } = fakeStripe({
      confirm: { type: "StripeCardError", code: "card_declined" },
    });
    const { db, updates } = fakeDb();
    await expect(checkFreeMonthCard(db, stripe, "org_1", { actor: "u1" })).resolves.toBe("refused");
    expect(raw.subscriptions.cancel).toHaveBeenCalled();
    expect(updates[0]).toMatchObject({ card_refused_reason: "declined" });
  });

  it("the bank wants a confirm we can't ask for here: refused (needs_action), the hold cancelled", async () => {
    const { stripe, raw } = fakeStripe({ confirm: "requires_action" });
    const { db, updates } = fakeDb();
    await expect(checkFreeMonthCard(db, stripe, "org_1", { actor: "u1" })).resolves.toBe("refused");
    expect(raw.paymentIntents.cancel).toHaveBeenCalled();
    expect(updates[0]).toMatchObject({ card_refused_reason: "needs_action" });
  });

  it("Stripe down: nothing changes, tried again later", async () => {
    const { stripe, raw } = fakeStripe({ confirm: "down" });
    const { db, updates } = fakeDb();
    await expect(checkFreeMonthCard(db, stripe, "org_1", { actor: "system" })).resolves.toBe(
      "retry",
    );
    expect(raw.subscriptions.cancel).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  it("already checked, or not a free month: nothing to do", async () => {
    const { stripe, raw } = fakeStripe({});
    const { db } = fakeDb();
    store.loadBilling.mockResolvedValueOnce({
      ...trialing,
      card_checked_at: "2026-11-30T00:00:00Z",
    });
    await expect(checkFreeMonthCard(db, stripe, "org_1", { actor: "u1" })).resolves.toBe("skipped");
    store.loadBilling.mockResolvedValueOnce({ ...trialing, status: "active" });
    await expect(checkFreeMonthCard(db, stripe, "org_1", { actor: "u1" })).resolves.toBe("skipped");
    expect(raw.subscriptions.retrieve).not.toHaveBeenCalled();
  });
});
