// What Waggle sells in Stripe, from the plans (Pricing Bible). Pure. Prices are found in Stripe
// by these lookup keys, so no price id lives in the environment: `pnpm stripe:catalog` creates
// them once per Stripe account (sandbox or live) and prints the ids.

import { EXTRAS, PAID_PLAN_IDS, PLANS, type PaidPlanId, type Plan, type PlanId } from "./plans";

export type Interval = "month" | "year";

export const PRICE_KEYS = {
  plan: (plan: PaidPlanId, interval: Interval) =>
    `waggle_${plan}_${interval === "year" ? "yearly" : "monthly"}`,
  extraAccount: (interval: Interval) =>
    `waggle_extra_account_${interval === "year" ? "yearly" : "monthly"}`,
  topUp: "waggle_top_up_200",
} as const;

export interface CatalogPrice {
  lookupKey: string;
  /** Cents. */
  amount: number;
  interval: Interval | null;
}

export interface CatalogProduct {
  key: string;
  name: string;
  description: string;
  prices: CatalogPrice[];
}

const cents = (usd: number) => Math.round(usd * 100);

/**
 * Pure: a plan's product description, the line Stripe Checkout shows under the plan. From the
 * plans as staff set them (Staff → Plans), so it says what the app says.
 */
export function planProductDescription(
  p: Pick<Plan, "name" | "accounts" | "replies" | "features">,
): string {
  // Stripe Checkout's line under the plan (Febron, 3 Dec): what Waggle does and what the plan
  // includes, in the app's words ("platforms", Worker Bee). Follow-ups stay out: Coming soon.
  const f = p.features;
  const parts = [
    `${p.accounts} platforms (then $${EXTRAS.accountUsd} each)`,
    `about ${p.replies.toLocaleString("en-US")} AI replies a month`,
    ...(f.team ? ["team members with their own logins"] : []),
    ...(f.leadsFlagged ? ["leads and complaints flagged"] : []),
  ];
  const list = f.autoReply
    ? `${parts.join(", ")}, and Worker Bee replies on its own once you trust it`
    : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  const who = f.team ? " and your team" : "";
  return `Waggle answers your Instagram, Facebook and TikTok comments and DMs for you${who}. ${p.name}: ${list}. Cancel any time in Your plan.`;
}

/** Stripe Checkout's line above the button for a free month (Febron, 3 Dec). */
export const FREE_MONTH_SUBMIT_TEXT =
  "$0 today. We'll email you 3 days before your first charge. Cancel before then and you won't pay a thing. We check your card with a $1 hold that's released right away; prepaid cards aren't accepted.";

/** Every product and price Waggle needs in Stripe (the plans: Staff → Plans, else the code's). */
export function catalog(list: Record<PlanId, Plan> = PLANS): CatalogProduct[] {
  // Free is no subscription, so it has no product.
  const plans = PAID_PLAN_IDS.map((id) => {
    const p = list[id];
    const prices: CatalogPrice[] = [
      { lookupKey: PRICE_KEYS.plan(id, "month"), amount: cents(p.monthlyUsd), interval: "month" },
    ];
    if (p.yearlyUsd !== null) {
      prices.push({
        lookupKey: PRICE_KEYS.plan(id, "year"),
        amount: cents(p.yearlyUsd),
        interval: "year",
      });
    }
    return {
      key: `waggle_${id}`,
      name: `Waggle ${p.name}`,
      description: planProductDescription(p),
      prices,
    };
  });
  return [
    ...plans,
    {
      key: "waggle_extra_account",
      name: "Extra connected account",
      description: "One more connected social account, on any plan.",
      // A subscription's items share one interval, so yearly plans get the yearly price (12 months).
      prices: [
        {
          lookupKey: PRICE_KEYS.extraAccount("month"),
          amount: cents(EXTRAS.accountUsd),
          interval: "month",
        },
        {
          lookupKey: PRICE_KEYS.extraAccount("year"),
          amount: cents(EXTRAS.accountUsd * 12),
          interval: "year",
        },
      ],
    },
    {
      key: "waggle_top_up",
      name: `${EXTRAS.topUp.replies} more AI replies`,
      description: `One time. Unused replies carry over ${EXTRAS.topUp.carryOverMonths} month.`,
      prices: [{ lookupKey: PRICE_KEYS.topUp, amount: cents(EXTRAS.topUp.usd), interval: null }],
    },
  ];
}
