import {
  checkoutAllowed,
  startTrialLabel,
  TRIAL,
  type PaidPlanId,
  type Plan,
  type PlanId,
} from "./plans";

// /plan as the free-month offer (board "Quick tour in the Inbox before the card", approved 1 Dec):
// what a card-first Owner sees after the tour, before the card. It takes over the separate start
// screen's words (the ticks, the real first-charge date, "Why a card?"). Pure, tested.

export interface OfferCard {
  plan: PaidPlanId;
  name: string;
  /** "3 accounts · ~300 replies". */
  limits: string;
  /** "$0 today · $49 on December 27". */
  price: string;
  /** The plan picked at sign-up (Solo by default): the honey border and the honey button. */
  highlighted: boolean;
  /** "Most picked" on Solo. */
  badge: string | null;
  /** "Start my free month", or "Use another card" after a refused card. */
  label: string;
}

export interface OfferCopy {
  done: string;
  title: string;
  body: string;
  /** Solo, then Team (only plans for sale). */
  cards: OfferCard[];
  ticks: string[];
  why: string;
  /** #125's refused card, said in place above the plans; null otherwise. */
  refused: { title: string; body: string; note: string } | null;
}

const usd = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

/** Pure: the offer's words, from the plans as staff set them. */
export function offerCopy(
  plans: Record<PlanId, Plan>,
  opts: {
    /** The plan picked at sign-up; Solo when not given. */
    pick: PaidPlanId;
    /** Free days (a promotion or a friend's link can make it longer). */
    trialDays?: number;
    /** The first charge's day (#125's `firstChargeAt` + `chargeDay`). Null: "then $49/month". */
    chargeOn: string | null;
    /** #125: the last card was refused for the free month (prepaid, or the $1 hold failed). */
    cardRefused?: boolean;
  },
): OfferCopy {
  const days = opts.trialDays ?? TRIAL.days;
  const ids = (["solo", "business"] as const).filter((id) => checkoutAllowed(plans[id]));
  const pick: PaidPlanId = ids.includes(opts.pick as "solo" | "business")
    ? opts.pick
    : (ids[0] ?? "solo");
  const cards = ids.map((id): OfferCard => {
    const p = plans[id];
    const highlighted = id === pick;
    return {
      plan: id,
      name: p.name,
      limits: `${p.accounts} accounts · ~${p.replies} replies`,
      price: opts.chargeOn
        ? `$0 today · ${usd(p.monthlyUsd)} on ${opts.chargeOn}`
        : `$0 today · then ${usd(p.monthlyUsd)}/month`,
      highlighted,
      badge: id === "solo" ? "Most picked" : null,
      label: opts.cardRefused && highlighted ? "Use another card" : startTrialLabel(days),
    };
  });
  return {
    done: "Tour done",
    title: "Now do this with your real customers",
    body: "Start your free month, connect your accounts, and Waggle reads the last 30 days you missed.",
    cards,
    ticks: [
      "We email you before the first charge",
      "Cancel anytime, one tap",
      "$1 card check, released",
    ],
    why: "So your accounts stay connected without a break when the month ends.",
    refused: opts.cardRefused
      ? {
          title: "This card can’t be used for the free month.",
          body: "Please use a debit or credit card.",
          note: "Nothing was charged.",
        }
      : null,
  };
}
