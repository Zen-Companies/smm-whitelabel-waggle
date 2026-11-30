import { startTrialLabel, TRIAL, type PaidPlanId, type Plan, type PlanId } from "./plans";

// Card-first onboarding, before the card (board "Card-first onboarding", approved 30 Nov). Right
// after sign-up the Owner sees "Waggle in 10 seconds" once (an example, no AI, no connecting),
// then "Start your free month": the plan in a box, what we promise, why we ask for a card, and
// Start my free month (Stripe opens only on that tap). Pure, tested.

/** The cookie that remembers which logins have seen the demo (so it never replays). */
export const DEMO_SEEN_COOKIE = "waggle-demo-seen";
/** Logins remembered in this browser (a shared computer keeps the newest few). */
const DEMO_SEEN_MAX = 5;
const UUID = /^[0-9a-f-]{36}$/i;

const seenList = (cookie: string | null | undefined): string[] =>
  (cookie ?? "")
    .split(".")
    .map((s) => s.trim())
    .filter((s) => UUID.test(s));

/** Pure: this login has seen "Waggle in 10 seconds" in this browser. */
export function demoSeen(cookie: string | null | undefined, userId: string): boolean {
  return seenList(cookie).includes(userId);
}

/** Pure: the cookie's new value once this login has seen the demo (newest last, at most 5). */
export function withDemoSeen(cookie: string | null | undefined, userId: string): string {
  const list = seenList(cookie).filter((id) => id !== userId);
  if (UUID.test(userId)) list.push(userId);
  return list.slice(-DEMO_SEEN_MAX).join(".");
}

/** Pure: the first word of the sign-up name, else the email's first part; never empty. */
export function firstWordOf(fullName: unknown, email: string | null | undefined): string {
  const full = typeof fullName === "string" ? fullName.trim() : "";
  return full.split(/\s+/)[0] || email?.split("@")[0] || "there";
}

export interface StartScreenCopy {
  hello: string;
  title: string;
  /** "Solo · full plan, 30 days". */
  planLine: string;
  /** "3 accounts · ~300 replies". */
  limits: string;
  /** "$0 today · $49 on Fri 27 Dec". */
  price: string;
  ticks: string[];
  why: string;
  plan: PaidPlanId;
  /** "Start my free month" (or "Start my 60 free days" with a promotion). */
  primary: string;
  /** "Choose Team instead" / "Choose Solo instead"; null when the other plan isn't for sale. */
  other: { label: string; plan: PaidPlanId } | null;
}

const usd = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

/** Pure: the start screen's words for the picked plan (Team shows Team's numbers). */
export function startScreenCopy(
  plans: Record<PlanId, Plan>,
  opts: {
    pick: PaidPlanId;
    firstName: string;
    /** Free days (a promotion or a friend's link can make it longer). */
    trialDays?: number;
    /**
     * The first charge's day ("January 8"), from free-month-final's `firstChargeAt` (two days
     * before the free month ends, the Friday before on a weekend) and `chargeDay`, as the
     * locked screen's own words use it. Null: "then $49/month".
     */
    chargeOn: string | null;
  },
): StartScreenCopy {
  const days = opts.trialDays ?? TRIAL.days;
  const plan = plans[opts.pick];
  const otherId: PaidPlanId = opts.pick === "solo" ? "business" : "solo";
  const other = plans[otherId];
  return {
    hello: `Hi ${opts.firstName}, your account is ready`,
    title: "Start your free month",
    planLine: `${plan.name} · full plan, ${days} days`,
    limits: `${plan.accounts} accounts · ~${plan.replies} replies`,
    price: opts.chargeOn
      ? `$0 today · ${usd(plan.monthlyUsd)} on ${opts.chargeOn}`
      : `$0 today · then ${usd(plan.monthlyUsd)}/month`,
    ticks: [
      "We email you before the first charge",
      "Cancel anytime, one tap",
      "$1 card check, released",
    ],
    why: "So your accounts stay connected without a break when the month ends.",
    plan: opts.pick,
    primary: startTrialLabel(days),
    other: other.forSale ? { label: `Choose ${other.name} instead`, plan: otherId } : null,
  };
}
