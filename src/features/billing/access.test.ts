import { describe, expect, it } from "vitest";
import {
  accessEndedAt,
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
    expect(c.note).toBeNull();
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

  it("start, with the real day of the first charge (Jason, 30 Nov)", () => {
    const c = lockedCopy("start", PLANS, { isOwner: true, chargeOn: "January 8" });
    expect(c.body).toBe(
      "Solo: $0 today, then $49 on January 8 and monthly after. Cancel anytime. We email you before the first charge.",
    );
  });

  it("a card refused for the free month: said in place, and another card can start it", () => {
    const c = lockedCopy("start", PLANS, {
      isOwner: true,
      cardRefused: true,
      chargeOn: "January 8",
    });
    expect(c.title).toBe("This card can’t be used for the free month.");
    expect(c.body).toBe(
      "Please use a debit or credit card. Solo: $0 today, then $49 on January 8 and monthly after.",
    );
    expect(c.primary).toEqual({ label: "Use another card", plan: "solo" });
    expect(c.secondary).toEqual({ label: "Choose Team instead", plan: "business" });
    expect(c.note).toBe("Nothing was charged.");
    // Teammates see the Owner line as before.
    expect(lockedCopy("start", PLANS, { isOwner: false, cardRefused: true }).primary).toBeNull();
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
    expect(lockedBack("/connect", "business")).toBe("/connect?pick=team");
    expect(lockedBack("/connect?all=1", "business")).toBe("/connect?all=1&pick=team");
    expect(lockedBack("/connect?pick=team", "solo")).toBe("/connect");
    expect(lockedBack("/connect", "solo")).toBe("/connect");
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

describe("the Staff switch", () => {
  it("only trial or free", () => {
    expect(isSignupMode("trial")).toBe(true);
    expect(isSignupMode("free")).toBe(true);
    expect(isSignupMode("solo")).toBe(false);
  });
});
