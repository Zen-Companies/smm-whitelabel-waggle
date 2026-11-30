import { describe, expect, it } from "vitest";
import { catalog, PRICE_KEYS } from "./catalog";
import {
  autoTopUpAllowed,
  billingFromSubscription,
  carriedReplies,
  isExtraAccountKey,
  parsePlanKey,
  isPayingBill,
  planIsLive,
  topUpsAllowed,
  type SubscriptionLike,
} from "./subscription";

const sub = (over: Partial<SubscriptionLike> = {}): SubscriptionLike => ({
  id: "sub_1",
  status: "trialing",
  customer: "cus_1",
  cancel_at_period_end: false,
  trial_end: 1_795_000_000,
  metadata: { organization_id: "org-1" },
  items: {
    data: [
      {
        quantity: 1,
        current_period_end: 1_797_000_000,
        price: { lookup_key: "waggle_business_monthly" },
      },
    ],
  },
  ...over,
});

describe("catalog", () => {
  it("has every plan price, the extras and the top-up, priced from the Bible", () => {
    const prices = Object.fromEntries(
      catalog()
        .flatMap((p) => p.prices)
        .map((p) => [p.lookupKey, p]),
    );
    expect(prices.waggle_solo_monthly.amount).toBe(4900);
    expect(prices.waggle_solo_yearly.amount).toBe(49000);
    expect(prices.waggle_business_monthly.amount).toBe(9900);
    expect(prices.waggle_business_yearly.amount).toBe(99000);
    expect(prices.waggle_team_monthly.amount).toBe(19900);
    expect(prices.waggle_team_yearly).toBeUndefined();
    expect(prices.waggle_extra_account_monthly.amount).toBe(1000);
    expect(prices.waggle_extra_account_yearly.amount).toBe(12000);
    expect(prices.waggle_top_up_200).toMatchObject({ amount: 1500, interval: null });
  });
  it("keys round-trip", () => {
    expect(parsePlanKey(PRICE_KEYS.plan("solo", "year"))).toEqual({
      plan: "solo",
      interval: "year",
    });
    expect(parsePlanKey(PRICE_KEYS.topUp)).toBeNull();
    expect(parsePlanKey("waggle_gold_monthly")).toBeNull();
    expect(isExtraAccountKey(PRICE_KEYS.extraAccount("month"))).toBe(true);
    expect(isExtraAccountKey("waggle_solo_monthly")).toBe(false);
  });
});

describe("billingFromSubscription", () => {
  it("reads the plan, interval, trial and period", () => {
    expect(billingFromSubscription(sub())).toEqual({
      stripe_customer_id: "cus_1",
      stripe_subscription_id: "sub_1",
      plan: "business",
      billing_interval: "month",
      status: "trialing",
      trial_ends_at: new Date(1_795_000_000_000).toISOString(),
      trial_days: null,
      current_period_end: new Date(1_797_000_000_000).toISOString(),
      cancel_at_period_end: false,
      extra_accounts: 0,
      ended_at: null,
    });
  });
  it("keeps when it ended (the grace before an unpaid free month disconnects)", () => {
    expect(
      billingFromSubscription(sub({ status: "canceled", ended_at: 1_796_000_000 })),
    ).toMatchObject({ status: "canceled", ended_at: new Date(1_796_000_000_000).toISOString() });
  });
  it("keeps how long the trial is (30 days with the free month)", () => {
    const row = billingFromSubscription(
      sub({ trial_start: 1_795_000_000 - 30 * 86_400, trial_end: 1_795_000_000 }),
    );
    expect(row.trial_days).toBe(30);
  });
  it("counts extra accounts", () => {
    const row = billingFromSubscription(
      sub({
        customer: { id: "cus_2" },
        items: {
          data: [
            {
              quantity: 1,
              current_period_end: 1,
              price: { lookup_key: "waggle_business_monthly" },
            },
            {
              quantity: 2,
              current_period_end: 1,
              price: { lookup_key: "waggle_extra_account_monthly" },
            },
          ],
        },
      }),
    );
    expect(row).toMatchObject({ stripe_customer_id: "cus_2", extra_accounts: 2 });
  });
  it("a cancel by date counts as ending (the portal's cancel)", () => {
    expect(billingFromSubscription(sub({ cancel_at: 1_795_516_695 })).cancel_at_period_end).toBe(
      true,
    );
    expect(billingFromSubscription(sub({ cancel_at: null })).cancel_at_period_end).toBe(false);
  });
});

describe("rules", () => {
  it("live statuses", () => {
    expect(planIsLive("trialing")).toBe(true);
    expect(planIsLive("past_due")).toBe(true);
    expect(planIsLive("canceled")).toBe(false);
    expect(planIsLive(null)).toBe(false);
  });
  it("carries over unused top-up replies, plan replies used first", () => {
    expect(carriedReplies({ planReplies: 200, topUpReplies: 200, used: 150 })).toBe(200);
    expect(carriedReplies({ planReplies: 200, topUpReplies: 200, used: 350 })).toBe(50);
    expect(carriedReplies({ planReplies: 200, topUpReplies: 200, used: 500 })).toBe(0);
  });
  it("automatic top-up: opt-in, at most twice a month", () => {
    expect(autoTopUpAllowed(false, 0)).toBe(false);
    expect(autoTopUpAllowed(true, 1)).toBe(true);
    expect(autoTopUpAllowed(true, 2)).toBe(false);
  });
});

describe("isPayingBill (Give a month, get a month: paying Owners only)", () => {
  it("a paid plan that's live, with its card (trialing, active, past due)", () => {
    for (const status of ["trialing", "active", "past_due"]) {
      expect(isPayingBill({ plan: "solo", status })).toBe(true);
      expect(isPayingBill({ plan: "business", status })).toBe(true);
    }
  });
  it("Free, no bill, or a plan that ended isn't paying", () => {
    expect(isPayingBill(null)).toBe(false);
    expect(isPayingBill(undefined)).toBe(false);
    expect(isPayingBill({ plan: "free", status: "active" })).toBe(false);
    expect(isPayingBill({ plan: null, status: null })).toBe(false);
    for (const status of ["canceled", "incomplete", "incomplete_expired", "unpaid", "paused"]) {
      expect(isPayingBill({ plan: "solo", status })).toBe(false);
    }
  });
});

describe("topUpsAllowed: who can buy 200 more replies (Jason, 30 Nov)", () => {
  it("Free never; Solo and Team in the free month yes; paid yes", () => {
    // Free: no paid plan, or one that ended.
    expect(topUpsAllowed(null)).toBe(false);
    expect(topUpsAllowed({ plan: null, status: null })).toBe(false);
    expect(topUpsAllowed({ plan: "solo", status: "canceled" })).toBe(false);
    expect(topUpsAllowed({ plan: "solo", status: "incomplete_expired" })).toBe(false);
    // The free month.
    expect(topUpsAllowed({ plan: "solo", status: "trialing" })).toBe(true);
    expect(topUpsAllowed({ plan: "business", status: "trialing" })).toBe(true);
    // Paid, and paid but the card being retried.
    expect(topUpsAllowed({ plan: "solo", status: "active" })).toBe(true);
    expect(topUpsAllowed({ plan: "business", status: "active" })).toBe(true);
    expect(topUpsAllowed({ plan: "solo", status: "past_due" })).toBe(true);
    // A status without a Waggle plan isn't one.
    expect(topUpsAllowed({ plan: "free", status: "active" })).toBe(false);
  });
});

describe("the free days offered (30 Nov: the trial ends at the first charge, before them)", () => {
  it("keeps the days offered at checkout, not Stripe's shorter trial", () => {
    const start = 1_800_000_000;
    const row = billingFromSubscription(
      sub({ trial_start: start, trial_end: start + 27 * 86_400, metadata: { free_days: "30" } }),
    );
    expect(row.trial_days).toBe(30);
    expect(row.trial_ends_at).toBe(new Date((start + 27 * 86_400) * 1000).toISOString());
  });

  it("older subscriptions (no free_days) count the trial itself", () => {
    const start = 1_800_000_000;
    expect(
      billingFromSubscription(sub({ trial_start: start, trial_end: start + 30 * 86_400 }))
        .trial_days,
    ).toBe(30);
    expect(
      billingFromSubscription(
        sub({ trial_start: start, trial_end: start + 7 * 86_400, metadata: { free_days: "x" } }),
      ).trial_days,
    ).toBe(7);
  });
});
