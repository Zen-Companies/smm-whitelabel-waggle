import { describe, expect, it } from "vitest";
import {
  accessEndedAt,
  FREE_MONTH_ACCOUNTS,
  freeMonthAccountsCopy,
  freeMonthCapped,
  freeMonthRepliesCopy,
  GRACE_DAYS,
  isSignupMode,
  lockedBack,
  lockedCopy,
  lockedPick,
  orgAccess,
  releaseDue,
  type AccessBill,
} from "./access";
import { PLANS } from "./plans";

const now = new Date("2026-12-10T12:00:00Z");
const day = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

const bill = (over: Partial<AccessBill> = {}): AccessBill => ({
  status: "trialing",
  plan: "solo",
  trial_ends_at: iso(now.getTime() + 20 * day),
  stripe_subscription_id: "sub_1",
  first_paid_at: null,
  ended_at: null,
  ...over,
});

describe("orgAccess: how an organization is classified", () => {
  it("an organization with the Free plan (made before the cutover, or while the switch said Free) is never locked", () => {
    expect(orgAccess({ freePlan: true, exempt: false, bill: null })).toEqual({ open: true });
    expect(
      orgAccess({ freePlan: true, exempt: false, bill: bill({ status: "canceled" }) }),
    ).toEqual({ open: true });
    expect(
      orgAccess({ freePlan: true, exempt: false, bill: bill({ status: "past_due" }) }),
    ).toEqual({ open: true });
  });

  it("a new organization with no free month yet is locked on 'start' (card before setup)", () => {
    expect(orgAccess({ freePlan: false, exempt: false, bill: null })).toEqual({
      open: false,
      reason: "start",
    });
    // Checkout started (a customer row) but never finished: still the start screen.
    expect(
      orgAccess({
        freePlan: false,
        exempt: false,
        bill: bill({ status: null, plan: null, trial_ends_at: null, stripe_subscription_id: null }),
      }),
    ).toEqual({ open: false, reason: "start" });
  });

  it("the free month and a paid plan open everything", () => {
    expect(orgAccess({ freePlan: false, exempt: false, bill: bill() })).toEqual({ open: true });
    expect(
      orgAccess({
        freePlan: false,
        exempt: false,
        bill: bill({ status: "active", first_paid_at: iso(now.getTime()) }),
      }),
    ).toEqual({ open: true });
  });

  it("past due after paying before keeps the plan while Stripe retries (as today)", () => {
    expect(
      orgAccess({
        freePlan: false,
        exempt: false,
        bill: bill({ status: "past_due", first_paid_at: iso(now.getTime() - 40 * day) }),
      }),
    ).toEqual({ open: true });
  });

  it("the free month's first charge failing ends access (trial_ended)", () => {
    expect(
      orgAccess({ freePlan: false, exempt: false, bill: bill({ status: "past_due" }) }),
    ).toEqual({ open: false, reason: "trial_ended" });
    expect(orgAccess({ freePlan: false, exempt: false, bill: bill({ status: "unpaid" }) })).toEqual(
      { open: false, reason: "trial_ended" },
    );
  });

  it("a cancelled free month ends access; a cancelled paid plan says the plan ended", () => {
    expect(
      orgAccess({ freePlan: false, exempt: false, bill: bill({ status: "canceled" }) }),
    ).toEqual({ open: false, reason: "trial_ended" });
    expect(
      orgAccess({
        freePlan: false,
        exempt: false,
        bill: bill({ status: "canceled", first_paid_at: iso(now.getTime() - 60 * day) }),
      }),
    ).toEqual({ open: false, reason: "plan_ended" });
  });

  it("exempt organizations (test brands, plan limits off, no Stripe) are never locked", () => {
    expect(orgAccess({ freePlan: false, exempt: true, bill: null })).toEqual({ open: true });
  });
});

describe("freeMonthCapped: 1 account during the free month", () => {
  it("only a new organization's trial is capped", () => {
    expect(FREE_MONTH_ACCOUNTS).toBe(1);
    expect(freeMonthCapped({ freePlan: false, status: "trialing" })).toBe(true);
    expect(freeMonthCapped({ freePlan: false, status: "active" })).toBe(false);
    expect(freeMonthCapped({ freePlan: false, status: null })).toBe(false);
    // Existing Free organizations keep their trial exactly as it was (3 on Solo, 6 on Team).
    expect(freeMonthCapped({ freePlan: true, status: "trialing" })).toBe(false);
  });
});

describe("the grace period before an unpaid free month's accounts disconnect", () => {
  it("counts from the first failed charge (the trial's end), or when a cancel took effect", () => {
    const end = now.getTime() - 2 * day;
    expect(accessEndedAt(bill({ status: "past_due", trial_ends_at: iso(end) }))).toEqual(
      new Date(end),
    );
    const cancelled = now.getTime() - 10 * day;
    expect(
      accessEndedAt(
        bill({ status: "canceled", ended_at: iso(cancelled), trial_ends_at: iso(end) }),
      ),
    ).toEqual(new Date(cancelled));
    expect(accessEndedAt(bill())).toBeNull();
  });

  it(`disconnects only after ${GRACE_DAYS} days, never for Free organizations or after paying`, () => {
    const ended = (daysAgo: number) =>
      bill({ status: "past_due", trial_ends_at: iso(now.getTime() - daysAgo * day) });
    expect(releaseDue({ freePlan: false, bill: ended(2.9), now })).toBe(false);
    expect(releaseDue({ freePlan: false, bill: ended(3), now })).toBe(true);
    expect(releaseDue({ freePlan: false, bill: ended(10), now })).toBe(true);
    // Legacy Free: never.
    expect(releaseDue({ freePlan: true, bill: ended(10), now })).toBe(false);
    // Paid within the grace: active, nothing to do.
    expect(
      releaseDue({
        freePlan: false,
        bill: bill({
          status: "active",
          trial_ends_at: iso(now.getTime() - 5 * day),
          first_paid_at: iso(now.getTime() - 4 * day),
        }),
        now,
      }),
    ).toBe(false);
    // Still in the free month, or never started one.
    expect(releaseDue({ freePlan: false, bill: bill(), now })).toBe(false);
    expect(releaseDue({ freePlan: false, bill: null, now })).toBe(false);
  });
});

describe("a paid plan that ended (paid once, then cancelled or failed until Stripe ended it)", () => {
  const paidEnded = (daysAgo: number, over: Partial<AccessBill> = {}) =>
    bill({
      status: "canceled",
      trial_ends_at: iso(now.getTime() - 90 * day),
      first_paid_at: iso(now.getTime() - 80 * day),
      ended_at: iso(now.getTime() - daysAgo * day),
      ...over,
    });

  it(`disconnects ${GRACE_DAYS} days after Stripe's ended_at, not before`, () => {
    expect(releaseDue({ freePlan: false, bill: paidEnded(2.9), now })).toBe(false);
    expect(releaseDue({ freePlan: false, bill: paidEnded(3), now })).toBe(true);
    expect(
      releaseDue({ freePlan: false, bill: paidEnded(3, { status: "incomplete_expired" }), now }),
    ).toBe(true);
  });

  it("legacy Free organizations that paid and ended are treated like any ended paid plan", () => {
    expect(releaseDue({ freePlan: true, bill: paidEnded(5), now })).toBe(true);
    // A legacy Free organization that never paid: still never.
    expect(
      releaseDue({
        freePlan: true,
        bill: bill({ status: "canceled", ended_at: iso(now.getTime() - 9 * day) }),
        now,
      }),
    ).toBe(false);
  });

  it("never while Stripe still retries or keeps it open unpaid, after restarting, or without ended_at", () => {
    expect(releaseDue({ freePlan: false, bill: paidEnded(9, { status: "past_due" }), now })).toBe(
      false,
    );
    expect(releaseDue({ freePlan: false, bill: paidEnded(9, { status: "unpaid" }), now })).toBe(
      false,
    );
    expect(releaseDue({ freePlan: false, bill: paidEnded(9, { status: "active" }), now })).toBe(
      false,
    );
    // An ending stored before ended_at existed: never swept.
    expect(releaseDue({ freePlan: true, bill: paidEnded(9, { ended_at: null }), now })).toBe(false);
  });
});

describe("the locked screen's words (board B)", () => {
  it("start: the free month on Solo, Team instead", () => {
    const c = lockedCopy("start", PLANS, { isOwner: true });
    expect(c.title).toBe("Start your free month to use Waggle");
    expect(c.body).toBe(
      "Solo: $0 for 30 days, then $49/month. Cancel anytime. We email you before the first charge.",
    );
    expect(c.primary).toEqual({ label: "Start my free month", plan: "solo" });
    expect(c.secondary).toEqual({ label: "Choose Team instead", plan: "business" });
  });

  it("trial ended: Start Solo · $49, and what happens to the accounts", () => {
    const c = lockedCopy("trial_ended", PLANS, { isOwner: true });
    expect(c.title).toBe("Your free month has ended.");
    expect(c.body).toBe("Start Solo to keep Waggle answering.");
    expect(c.primary).toEqual({ label: "Start Solo · $49", plan: "solo" });
    expect(c.secondary).toBeNull();
    expect(c.note).toBe(
      "Without a plan, your connected accounts disconnect after 3 days. Your answers and history are kept.",
    );
  });

  it("a Team free month whose charge failed offers Team's own price", () => {
    const c = lockedCopy("trial_ended", PLANS, { isOwner: true, unpaidPlan: "business" });
    expect(c.primary).toEqual({ label: "Start Team · $99", plan: "business" });
    expect(c.body).toBe("Start Team to keep Waggle answering.");
  });

  it("teammates are told who can start it, with no buttons", () => {
    const c = lockedCopy("start", PLANS, { isOwner: false });
    expect(c.primary).toBeNull();
    expect(c.body).toBe("Only the organization’s Owner can start it. Ask them to open Waggle.");
  });
});

describe("right after sign-up: the locked screen with the picked plan, no jump to Stripe (30 Nov)", () => {
  const q = (s: string) => new URLSearchParams(s);

  it("the plan picked at sign-up is the one Start my free month starts; Solo by default", () => {
    expect(lockedPick(q("start=solo"), PLANS)).toBe("solo");
    expect(lockedPick(q("start=team"), PLANS)).toBe("business");
    expect(lockedPick(q(""), PLANS)).toBe("solo");
    expect(lockedPick(q("start=business"), PLANS)).toBe("solo");
  });

  it("back from Stripe without starting: the pick rides along as pick=team", () => {
    expect(lockedPick(q("pick=team"), PLANS)).toBe("business");
    expect(lockedPick(q("pick=solo"), PLANS)).toBe("solo");
  });

  it("Team off sale: Solo", () => {
    const offSale = { ...PLANS, business: { ...PLANS.business, forSale: false } };
    expect(lockedPick(q("start=team"), offSale)).toBe("solo");
  });

  it("Stripe comes back to the same screen, Team still picked", () => {
    expect(lockedBack("/welcome", "business")).toBe("/welcome?pick=team");
    expect(lockedBack("/welcome?all=1", "business")).toBe("/welcome?all=1&pick=team");
    expect(lockedBack("/welcome?pick=team", "solo")).toBe("/welcome");
    expect(lockedBack("/welcome", "solo")).toBe("/welcome");
  });

  it("Team picked: Start my free month starts Team, Choose Solo instead", () => {
    const c = lockedCopy("start", PLANS, { isOwner: true, pick: "business" });
    expect(c.title).toBe("Start your free month to use Waggle");
    expect(c.body).toBe(
      "Team: $0 for 30 days, then $99/month. Cancel anytime. We email you before the first charge.",
    );
    expect(c.primary).toEqual({ label: "Start my free month", plan: "business" });
    expect(c.secondary).toEqual({ label: "Choose Solo instead", plan: "solo" });
  });
});

describe("the 2nd account during the free month (board C)", () => {
  it("Solo: $49 today, up to 3 accounts, the tapped platform connects after", () => {
    const c = freeMonthAccountsCopy(PLANS.solo, { connected: 1, platform: "facebook" });
    expect(c.top).toBe("Free month · 1 of 1 account");
    expect(c.title).toBe("Your free month includes 1 account");
    expect(c.body).toEqual([
      { text: "Start Solo now to connect up to 3 accounts. " },
      { text: "$49 today", bold: true },
      { text: ", then monthly from today. Your free days end now." },
    ]);
    expect(c.cta).toBe("Start Solo now · $49");
    expect(c.keep).toBe("Keep my free month");
    expect(c.note).toBe("Uses the card you added. After paying, Facebook connects right away.");
  });

  it("Team: $99 today, up to 6", () => {
    const c = freeMonthAccountsCopy(PLANS.business, { connected: 1, platform: null });
    expect(c.body[0]!.text).toBe("Start Team now to connect up to 6 accounts. ");
    expect(c.cta).toBe("Start Team now · $99");
    expect(c.note).toBe("Uses the card you added. After paying, it connects right away.");
  });
});

describe("out of replies during the free month (30 Nov): start the plan, no top-ups", () => {
  it("Solo: $49 today, the free days end now, then 200 for $15", () => {
    const c = freeMonthRepliesCopy(PLANS.solo, { out: true, resetsOn: "December 1" });
    expect(c.top).toBe("Free month · replies used up");
    expect(c.title).toBe("You’re out of AI replies");
    expect(c.body.map((s) => s.text).join("")).toBe(
      "Waggle has stopped writing replies until December 1. New messages still arrive in your Inbox, and you can answer them yourself. " +
        "Extra replies can’t be bought during your free month. Start Solo now: $49 today, then monthly from today. Your free days end now. " +
        "After that you can add 200 replies for $15 whenever you need them.",
    );
    expect(c.body.find((s) => s.bold)?.text).toBe("$49 today");
    expect(c.cta).toBe("Start Solo now · $49");
    expect(c.keep).toBe("Keep my free month");
    expect(c.note).toBe("Uses the card you added.");
    expect(c.success).toBe("You’re on Solo");
    expect(c.paid).toBe("Paid today. It renews from today. You can add 200 replies for $15 now.");
  });

  it("running low, Team: $99 today", () => {
    const c = freeMonthRepliesCopy(PLANS.business, { out: false });
    expect(c.top).toBe("Free month");
    expect(c.title).toBe("Need more AI replies?");
    expect(c.body[0]!.text).toBe("Extra replies can’t be bought during your free month. ");
    expect(c.cta).toBe("Start Team now · $99");
  });

  it("the 2nd account's pop-up keeps its own paid line", () => {
    expect(freeMonthAccountsCopy(PLANS.solo, { connected: 1, platform: null }).paid).toBe(
      "Paid today. It renews from today, and you can connect more accounts now.",
    );
  });
});

describe("the Staff switch", () => {
  it("only trial or free", () => {
    expect(isSignupMode("trial")).toBe(true);
    expect(isSignupMode("free")).toBe(true);
    expect(isSignupMode("solo")).toBe(false);
  });
});
