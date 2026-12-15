import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import type { ServiceClient } from "@/lib/supabase/service";

// Review of release #78: Stripe's trial_will_end is queued as a reminder even when it lands after
// a newer event for the same subscription (it's the only one Stripe sends). Mocked database.

vi.mock("server-only", () => ({}));
const queueTrialReminder = vi.fn(async () => "trial reminder queued");
vi.mock("./trial-reminder-send", () => ({
  queueTrialReminder: (...a: unknown[]) => queueTrialReminder(...(a as [])),
}));
vi.mock("./usage-charges", () => ({ queueUsageCharge: vi.fn() }));
vi.mock("./referrals", () => ({
  markBankedUsed: vi.fn(),
  markReferralRewardDue: vi.fn(),
  queueReferralMonthsApplied: vi.fn(),
}));
const lifecycle = vi.fn((): { event: string; details: Record<string, unknown> }[] => []);
const queueForOwners = vi.fn();
vi.mock("@/lib/crm", () => ({
  cancelUndoneKey: (b: { stripe_subscription_id: string; stripe_event_at: string }) =>
    `cancel_undone:${b.stripe_subscription_id}:${b.stripe_event_at}`,
  lifecycleEvents: () => lifecycle(),
  organizationHasPaid: async () => false,
  queueForOwners: (...a: unknown[]) => queueForOwners(...a),
  queueQuietly: vi.fn(async (work: () => Promise<void>) => work()),
}));
const markFreeMonthOnboardingDone = vi.fn(async () => 1);
vi.mock("@/lib/setup/onboarding", () => ({
  markFreeMonthOnboardingDone: (...a: unknown[]) => markFreeMonthOnboardingDone(...(a as [])),
}));
const writeAudit = vi.fn(async () => undefined);
vi.mock("@/lib/audit", () => ({ writeAudit: (...a: unknown[]) => writeAudit(...(a as [])) }));

const { applyStripeEvent, paidFields, trialExtrasAfter } = await import("./billing-store");

const TRIAL_END = Date.parse("2026-12-24T10:00:00Z") / 1000;
const sub = {
  id: "sub_1",
  status: "trialing",
  customer: "cus_1",
  cancel_at_period_end: false,
  cancel_at: null,
  trial_start: TRIAL_END - 30 * 86_400,
  trial_end: TRIAL_END,
  metadata: { organization_id: "org-1" },
  items: {
    data: [
      {
        quantity: 1,
        current_period_end: TRIAL_END,
        price: { lookup_key: "waggle_solo_monthly", unit_amount: 4900 },
      },
    ],
  },
} as unknown as Stripe.Subscription;

function fakeDb(stored: Record<string, unknown>) {
  const writes: string[] = [];
  const from = (table: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      is: () => q,
      order: () => q,
      limit: () => Promise.resolve({ data: [{ id: "brand-1" }], error: null }),
      maybeSingle: () => Promise.resolve({ data: stored, error: null }),
      upsert: () => {
        writes.push(table);
        return Promise.resolve({ error: null });
      },
      update: (row: Record<string, unknown>) => {
        writes.push(`${table} ${JSON.stringify(row)}`);
        return { eq: () => Promise.resolve({ error: null }) };
      },
      insert: (row: Record<string, unknown>) => {
        writes.push(`${table} insert ${String(row.action ?? "")}`);
        return Promise.resolve({ error: null });
      },
    };
    return q;
  };
  return { client: { from } as unknown as ServiceClient, writes };
}

describe("Stripe's trial_will_end", () => {
  it("queues the reminder even when it arrives after a newer event", async () => {
    const d = fakeDb({
      organization_id: "org-1",
      stripe_subscription_id: "sub_1",
      stripe_event_at: "2026-12-21T11:00:00.000Z",
    });
    const event = {
      id: "evt_1",
      type: "customer.subscription.trial_will_end",
      created: Date.parse("2026-12-21T10:00:00Z") / 1000,
      data: { object: sub },
    } as unknown as Stripe.Event;
    expect(await applyStripeEvent(d.client, event)).toBe(
      "ignored: older than the stored subscription",
    );
    expect(queueTrialReminder).toHaveBeenCalledWith(d.client, "org-1", sub);
    // The stored bill isn't overwritten by the older event.
    expect(d.writes).toEqual([]);
    expect(writeAudit).toHaveBeenCalledWith(
      d.client,
      expect.objectContaining({ action: "billing.trial_reminder_queued" }),
    );
  });
});

describe("CRM events from Stripe (30 Nov)", () => {
  const stored = {
    organization_id: "org-1",
    stripe_subscription_id: "sub_1",
    stripe_event_at: "2026-12-01T10:00:00.000Z",
    status: "active",
    plan: "solo",
    cancel_at_period_end: true,
  };

  it("a kept plan is keyed by the undo, not the Stripe event (the app may have queued it)", async () => {
    lifecycle.mockReturnValueOnce([{ event: "cancel_undone", details: {} }]);
    queueForOwners.mockClear();
    const d = fakeDb(stored);
    const event = {
      id: "evt_undo",
      type: "customer.subscription.updated",
      created: Date.parse("2026-12-02T10:00:00Z") / 1000,
      data: { object: { ...sub, status: "active" } },
    } as unknown as Stripe.Event;
    await applyStripeEvent(d.client, event);
    expect(queueForOwners).toHaveBeenCalledWith(d.client, "org-1", {
      event: "cancel_undone",
      details: {},
      dedupeKey: "cancel_undone:sub_1:2026-12-01T10:00:00.000Z",
    });
    expect(writeAudit).toHaveBeenCalledWith(
      d.client,
      expect.objectContaining({ action: "billing.cancel_undone" }),
    );
  });

  it("payment_failed names the unpaid invoice", async () => {
    lifecycle.mockReturnValueOnce([{ event: "payment_failed", details: {} }]);
    queueForOwners.mockClear();
    const d = fakeDb({ ...stored, cancel_at_period_end: false });
    const event = {
      id: "evt_fail",
      type: "customer.subscription.updated",
      created: Date.parse("2026-12-02T10:00:00Z") / 1000,
      data: { object: { ...sub, status: "past_due", latest_invoice: "in_9" } },
    } as unknown as Stripe.Event;
    await applyStripeEvent(d.client, event);
    expect(queueForOwners).toHaveBeenCalledWith(d.client, "org-1", {
      event: "payment_failed",
      details: { invoice: "in_9" },
      dedupeKey: "evt_fail:payment_failed",
    });
  });

  it("invoice.payment_failed stores the hosted invoice page as the pay link", async () => {
    const d = fakeDb({ organization_id: "org-1" });
    const event = {
      id: "evt_inv",
      type: "invoice.payment_failed",
      created: Date.parse("2026-12-02T10:00:00Z") / 1000,
      data: {
        object: {
          id: "in_9",
          customer: "cus_1",
          hosted_invoice_url: "https://invoice.stripe.com/i/acct_1/test_abc",
        },
      },
    } as unknown as Stripe.Event;
    expect(await applyStripeEvent(d.client, event)).toBe("pay link stored");
    expect(d.writes).toEqual([
      'org_billing {"pay_link":"https://invoice.stripe.com/i/acct_1/test_abc","pay_link_invoice":"in_9"}',
    ]);
  });
});

describe("checkout.session.expired (drop-offs, 3 Dec)", () => {
  const expired = (metadata: Record<string, string>) =>
    ({
      id: "evt_exp",
      type: "checkout.session.expired",
      created: Date.parse("2026-12-03T10:00:00Z") / 1000,
      data: {
        object: {
          id: "cs_1",
          created: Date.parse("2026-12-02T10:00:00Z") / 1000,
          metadata,
        },
      },
    }) as unknown as Stripe.Event;

  it("records a plan checkout that was left, on the organization's timeline", async () => {
    const d = fakeDb({ organization_id: "org-1" });
    expect(
      await applyStripeEvent(
        d.client,
        expired({ kind: "plan", organization_id: "org-1", card_check: "1" }),
      ),
    ).toBe("checkout expired");
    expect(writeAudit).toHaveBeenCalledWith(
      d.client,
      expect.objectContaining({ action: "billing.checkout_expired", actor: "system" }),
    );
  });

  it("ignores other checkouts (top-ups) and ones without an organization", async () => {
    const d = fakeDb({});
    expect(
      await applyStripeEvent(d.client, expired({ kind: "top_up", organization_id: "o" })),
    ).toBe("ignored");
    expect(await applyStripeEvent(d.client, expired({ kind: "plan" }))).toBe("ignored");
  });
});

describe("paidFields (no Free plan, 30 Nov)", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  it("marks the first payment once, and never moves it", () => {
    expect(paidFields(null, "active", now)).toEqual({ first_paid_at: now.toISOString() });
    expect(
      paidFields({ first_paid_at: null, accounts_released_at: null }, "trialing", now),
    ).toEqual({});
    expect(
      paidFields(
        { first_paid_at: "2026-11-01T00:00:00Z", accounts_released_at: null },
        "active",
        now,
      ),
    ).toEqual({});
  });
  it("a live plan again clears the swept mark so a later ending is swept again", () => {
    expect(
      paidFields(
        { first_paid_at: null, accounts_released_at: "2026-12-05T00:00:00Z" },
        "active",
        now,
      ),
    ).toEqual({ first_paid_at: now.toISOString(), accounts_released_at: null });
    expect(
      paidFields(
        { first_paid_at: null, accounts_released_at: "2026-12-05T00:00:00Z" },
        "canceled",
        now,
      ),
    ).toEqual({});
  });
});

describe("trialExtrasAfter (Jason, 30 Nov): the free month's extras once the first bill is made", () => {
  it("clears the running total when the free month is billed, keeps it otherwise", () => {
    const t = { status: "trialing", trial_extra_cents: 723 };
    expect(trialExtrasAfter(t, "active")).toEqual({ trial_extra_cents: 0 });
    expect(trialExtrasAfter(t, "past_due")).toEqual({ trial_extra_cents: 0 });
    expect(trialExtrasAfter(t, "trialing")).toEqual({});
    // Cancelled in the free month: the jobs route deletes the pending items first.
    expect(trialExtrasAfter(t, "canceled")).toEqual({});
    expect(trialExtrasAfter({ status: "active", trial_extra_cents: 0 }, "active")).toEqual({});
    expect(trialExtrasAfter(null, "active")).toEqual({});
  });
});

describe("a free-forever code's plan (TestFi, review fixes 16 Dec)", () => {
  const freeSub = {
    ...sub,
    status: "active",
    trial_start: null,
    trial_end: null,
    metadata: { organization_id: "org-1", free_code: "promo_1" },
  } as unknown as Stripe.Subscription;
  const created = {
    id: "evt_free",
    type: "customer.subscription.created",
    created: Date.parse("2026-12-16T10:00:00Z") / 1000,
    data: { object: freeSub },
  } as unknown as Stripe.Event;

  it("isn't told to HighLevel as a payment, and ends onboarding", async () => {
    lifecycle.mockReturnValueOnce([{ event: "trial_converted", details: {} }]);
    queueForOwners.mockClear();
    markFreeMonthOnboardingDone.mockClear();
    const d = fakeDb({ organization_id: "org-1" });
    await applyStripeEvent(d.client, created);
    expect(queueForOwners).not.toHaveBeenCalledWith(
      d.client,
      "org-1",
      expect.objectContaining({ event: "trial_converted" }),
    );
    expect(markFreeMonthOnboardingDone).toHaveBeenCalledWith(d.client, {
      organizationId: "org-1",
      userId: null,
    });
  });

  it("a normal first payment is still told to HighLevel", async () => {
    lifecycle.mockReturnValueOnce([{ event: "trial_converted", details: {} }]);
    queueForOwners.mockClear();
    markFreeMonthOnboardingDone.mockClear();
    const d = fakeDb({ organization_id: "org-1" });
    await applyStripeEvent(d.client, {
      ...created,
      data: { object: { ...freeSub, metadata: { organization_id: "org-1" } } },
    } as unknown as Stripe.Event);
    expect(queueForOwners).toHaveBeenCalledWith(
      d.client,
      "org-1",
      expect.objectContaining({ event: "trial_converted" }),
    );
    expect(markFreeMonthOnboardingDone).not.toHaveBeenCalled();
  });
});

describe("checkout.session.expired with a live plan (review fix, 16 Dec)", () => {
  it("no checkout-abandoned email when the organization already has a plan", async () => {
    queueForOwners.mockClear();
    const d = fakeDb({ organization_id: "org-1", status: "active" });
    await applyStripeEvent(d.client, {
      id: "evt_exp2",
      type: "checkout.session.expired",
      created: Date.parse("2026-12-17T10:00:00Z") / 1000,
      data: {
        object: {
          id: "cs_left",
          created: Date.parse("2026-12-16T10:00:00Z") / 1000,
          metadata: { kind: "plan", organization_id: "org-1", card_check: "1" },
        },
      },
    } as unknown as Stripe.Event);
    expect(queueForOwners).not.toHaveBeenCalled();
  });
  it("still sent when there's no live plan", async () => {
    queueForOwners.mockClear();
    const d = fakeDb({ organization_id: "org-1", status: null });
    await applyStripeEvent(d.client, {
      id: "evt_exp3",
      type: "checkout.session.expired",
      created: Date.parse("2026-12-17T10:00:00Z") / 1000,
      data: {
        object: {
          id: "cs_left2",
          created: Date.parse("2026-12-16T10:00:00Z") / 1000,
          metadata: { kind: "plan", organization_id: "org-1" },
        },
      },
    } as unknown as Stripe.Event);
    expect(queueForOwners).toHaveBeenCalledWith(
      d.client,
      "org-1",
      expect.objectContaining({ event: "checkout_abandoned" }),
    );
  });
});
