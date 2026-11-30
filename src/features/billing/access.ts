import { parseStartParam, START_PLAN_ID } from "@/lib/checkout-link";
import { platformLabel } from "@/lib/social/platforms";
import {
  checkoutAllowed,
  EXTRAS,
  isPaidPlanId,
  TRIAL,
  type PaidPlanId,
  type Plan,
  type PlanId,
} from "./plans";
import { planIsLive } from "./subscription";
import { outLine } from "./upgrade-offer";

// No Free plan for new sign-ups (board "No Free plan", Option A, approved 30 Nov by Febron, from
// Walter). Pure: who may use Waggle, what the locked screen says, the free month's 1 account and
// when an unpaid free month's accounts disconnect.
//
// How an organization is classified: organizations.free_plan.
//   true  → it has the Free plan, as before (no card, 1 account, 100 replies) whenever no paid
//           plan is live. Every organization that existed at the cutover (the migration set it),
//           and any made while Staff → Switches said "New sign-ups start on: Free".
//   false → no Free plan. Until a free month or a paid plan exists it sees the locked screen; its
//           free month connects 1 account; if the free month ends unpaid, access ends and its
//           accounts disconnect after GRACE_DAYS.

/** Connected accounts during a new organization's free month (Solo's 3 or Team's 6 once paid). */
export const FREE_MONTH_ACCOUNTS = 1;

/** Days after an unpaid free month ends before its accounts disconnect (card retry, pay link). */
export const GRACE_DAYS = 3;

/** Staff → Switches: what new sign-ups start on. */
export type SignupMode = "trial" | "free";
export const SIGNUP_MODES: readonly SignupMode[] = ["trial", "free"];
export const isSignupMode = (v: unknown): v is SignupMode =>
  typeof v === "string" && (SIGNUP_MODES as readonly string[]).includes(v);

export interface AccessBill {
  status: string | null;
  plan: string | null;
  trial_ends_at: string | null;
  stripe_subscription_id: string | null;
  /** First time the subscription was active (paid). */
  first_paid_at: string | null;
  /** Stripe's ended_at, once the subscription ended. */
  ended_at?: string | null;
}

export type LockReason = "start" | "trial_ended" | "plan_ended";
export type OrgAccess = { open: true } | { open: false; reason: LockReason };

/** Pure: whether this bill has ever had a subscription or a trial. */
const everSubscribed = (bill: AccessBill | null) =>
  !!bill && (!!bill.stripe_subscription_id || !!bill.trial_ends_at);

/**
 * Pure: whether the organization may use Waggle. `exempt`: an organization holding a test brand,
 * plan limits switched off, or no Stripe on this server (nothing to pay with): never locked.
 */
export function orgAccess(input: {
  freePlan: boolean;
  exempt: boolean;
  bill: AccessBill | null;
}): OrgAccess {
  const { freePlan, exempt, bill } = input;
  if (freePlan || exempt) return { open: true };
  if (bill && planIsLive(bill.status) && isPaidPlanId(bill.plan)) {
    // The free month's first charge failed: access ends (Stripe still retries; paying reopens).
    // Past due after paying before keeps the plan while Stripe retries, as it always did.
    if (bill.status === "past_due" && !bill.first_paid_at) {
      return { open: false, reason: "trial_ended" };
    }
    return { open: true };
  }
  if (!everSubscribed(bill)) return { open: false, reason: "start" };
  return { open: false, reason: bill!.first_paid_at ? "plan_ended" : "trial_ended" };
}

/** Pure: a new organization's free month connects FREE_MONTH_ACCOUNTS (Free ones keep theirs). */
export function freeMonthCapped(input: { freePlan: boolean; status: string | null }): boolean {
  return !input.freePlan && input.status === "trialing";
}

const ENDED = new Set(["canceled", "incomplete_expired"]);
const UNPAID = new Set(["past_due", "unpaid", "paused"]);

/**
 * Pure: when an unpaid free month's access ended: the first failed charge (the trial's end), or
 * when a cancel took effect. Null while the plan is live and paid up, or never started.
 */
export function accessEndedAt(bill: AccessBill | null): Date | null {
  if (!bill?.status) return null;
  if (ENDED.has(bill.status)) {
    const at = bill.ended_at ?? bill.trial_ends_at;
    return at ? new Date(at) : null;
  }
  if (UNPAID.has(bill.status) && bill.trial_ends_at) return new Date(bill.trial_ends_at);
  return null;
}

/**
 * Pure: whether an organization's connected accounts should be disconnected now (GRACE_DAYS after
 * access ended; paying or restarting within the grace makes the plan live again, so nothing is
 * disconnected). Two cases:
 *
 * - An unpaid free month (never paid): only organizations without the Free plan. From the first
 *   failed charge (the trial's end) or when a cancel took effect.
 * - A paid plan that ended (paid at least once, then cancelled, or its payments failed until
 *   Stripe ended the subscription; approved 30 Nov): every organization, legacy Free ones too.
 *   An organization that paid has left Free behind; when what it paid for ends, its accounts
 *   stop costing like anyone's. Counted from Stripe's ended_at only: a subscription still being
 *   retried (past due) or kept open unpaid (`unpaid`) hasn't ended, and an ending stored before
 *   ended_at existed (null) is never swept.
 */
export function releaseDue(input: {
  freePlan: boolean;
  bill: AccessBill | null;
  now: Date;
}): boolean {
  const { freePlan, bill, now } = input;
  if (!bill) return false;
  const grace = GRACE_DAYS * 86_400_000;
  if (bill.first_paid_at) {
    if (!bill.status || !ENDED.has(bill.status) || !bill.ended_at) return false;
    return now.getTime() - new Date(bill.ended_at).getTime() >= grace;
  }
  if (freePlan) return false;
  if (!bill.trial_ends_at && !bill.stripe_subscription_id) return false;
  const ended = accessEndedAt(bill);
  if (!ended) return false;
  return now.getTime() - ended.getTime() >= grace;
}

// Right after sign-up (/welcome?start=solo, or team) the locked screen shows with the picked plan
// ready on Start my free month; Stripe opens only when the Owner taps it (Febron, 30 Nov: no jump
// straight to Checkout). Backing out of Stripe comes back to the same screen: Stripe's way back
// drops `start` (quietCancelPath), so a Team pick rides along as `pick=team`.

/** Pure: the plan the locked screen starts: the one picked at sign-up, else Solo. */
export function lockedPick(params: URLSearchParams, plans: Record<PlanId, Plan>): PaidPlanId {
  const start = parseStartParam(params.get("start") ?? params.get("pick"));
  const id = start ? START_PLAN_ID[start] : "solo";
  return checkoutAllowed(plans[id]) ? id : "solo";
}

/** Pure: the page Stripe comes back to, keeping a Team pick (`pick=team`). */
export function lockedBack(back: string, pick: PaidPlanId): string {
  const url = new URL(back, "http://waggle.local");
  if (pick === "business") url.searchParams.set("pick", "team");
  else url.searchParams.delete("pick");
  const q = url.searchParams.toString();
  return q ? `${url.pathname}?${q}` : url.pathname;
}

export interface LockedCopy {
  title: string;
  body: string;
  /** The button and the plan it starts; null for teammates. */
  primary: { label: string; plan: PaidPlanId } | null;
  secondary: { label: string; plan: PaidPlanId } | null;
  note: string | null;
}

const usd = (v: number) => `$${v.toLocaleString("en-US")}`;

/** Pure: the locked screen (board B), from the plans as staff set them. */
export function lockedCopy(
  reason: LockReason,
  plans: Record<PlanId, Plan>,
  opts: {
    isOwner: boolean;
    trialDays?: number;
    /** After a free month whose first charge failed: its plan (that invoice is what gets paid). */
    unpaidPlan?: PaidPlanId | null;
    /** Start: the plan picked at sign-up (lockedPick); Solo when not given. */
    pick?: PaidPlanId;
  },
): LockedCopy {
  const days = opts.trialDays ?? TRIAL.days;
  const ownerOnly = "Only the organization’s Owner can start it. Ask them to open Waggle.";
  if (reason === "start") {
    const pickId: PaidPlanId = opts.pick ?? "solo";
    const otherId: PaidPlanId = pickId === "solo" ? "business" : "solo";
    const picked = plans[pickId];
    const other = plans[otherId];
    return {
      title: "Start your free month to use Waggle",
      body: opts.isOwner
        ? `${picked.name}: $0 for ${days} days, then ${usd(picked.monthlyUsd)}/month. Cancel anytime. We email you before the first charge.`
        : ownerOnly,
      primary: opts.isOwner ? { label: "Start my free month", plan: pickId } : null,
      secondary:
        opts.isOwner && other.forSale
          ? { label: `Choose ${other.name} instead`, plan: otherId }
          : null,
      note: null,
    };
  }
  const restartId: PaidPlanId = opts.unpaidPlan ?? "solo";
  const restart = plans[restartId];
  return {
    title: reason === "trial_ended" ? "Your free month has ended." : "Your plan has ended.",
    body: opts.isOwner ? `Start ${restart.name} to keep Waggle answering.` : ownerOnly,
    primary: opts.isOwner
      ? { label: `Start ${restart.name} · ${usd(restart.monthlyUsd)}`, plan: restartId }
      : null,
    secondary: null,
    // Both endings disconnect after the grace (a paid plan that ended too, 30 Nov).
    note: `Without a plan, your connected accounts disconnect after ${GRACE_DAYS} days. Your answers and history are kept.`,
  };
}

export interface CopySeg {
  text: string;
  bold?: boolean;
}

export interface FreeMonthAccountsCopy {
  top: string;
  title: string;
  body: CopySeg[];
  cta: string;
  keep: string;
  note: string;
  /** After paying: "You’re on Solo". */
  success: string;
  /** After paying: the line under it, what's open now. */
  paid: string;
}

/**
 * Pure: the pop-up for a 2nd account during the free month (board C). `plan` is the free month's
 * plan (Solo, or Team: $99 for 6); the price is taken today and the plan renews from today.
 */
export function freeMonthAccountsCopy(
  plan: Plan,
  opts: { connected: number; platform: string | null; yearly?: boolean },
): FreeMonthAccountsCopy {
  const price = opts.yearly && plan.yearlyUsd !== null ? plan.yearlyUsd : plan.monthlyUsd;
  const n = FREE_MONTH_ACCOUNTS;
  return {
    top: `Free month · ${Math.min(opts.connected, n)} of ${n} account${n === 1 ? "" : "s"}`,
    title: `Your free month includes ${n} account${n === 1 ? "" : "s"}`,
    body: [
      { text: `Start ${plan.name} now to connect up to ${plan.accounts} accounts. ` },
      { text: `${usd(price)} today`, bold: true },
      {
        text: `, then ${opts.yearly ? "yearly" : "monthly"} from today. Your free days end now.`,
      },
    ],
    cta: `Start ${plan.name} now · ${usd(price)}`,
    keep: "Keep my free month",
    note: `Uses the card you added. After paying, ${opts.platform ? platformLabel(opts.platform) : "it"} connects right away.`,
    success: `You’re on ${plan.name}`,
    paid: "Paid today. It renews from today, and you can connect more accounts now.",
  };
}

/**
 * Pure: out of (`out`) or running low on AI replies during the free month (decided by Febron,
 * 30 Nov). Extra replies can't be bought in the free month: the same "Start Solo now · $49" as a
 * 2nd account (Team: $99), then top-ups (200 for $15) work as on any paid plan.
 */
export function freeMonthRepliesCopy(
  plan: Plan,
  opts: { out: boolean; resetsOn?: string; yearly?: boolean },
): FreeMonthAccountsCopy {
  const price = opts.yearly && plan.yearlyUsd !== null ? plan.yearlyUsd : plan.monthlyUsd;
  const more = `${EXTRAS.topUp.replies} replies for $${EXTRAS.topUp.usd}`;
  return {
    top: opts.out ? "Free month · replies used up" : "Free month",
    title: opts.out ? "You’re out of AI replies" : "Need more AI replies?",
    body: [
      ...(opts.out ? [{ text: `${outLine(opts.resetsOn)} ` }] : []),
      { text: "Extra replies can’t be bought during your free month. " },
      { text: `Start ${plan.name} now: ` },
      { text: `${usd(price)} today`, bold: true },
      {
        text: `, then ${opts.yearly ? "yearly" : "monthly"} from today. Your free days end now. After that you can add ${more} whenever you need them.`,
      },
    ],
    cta: `Start ${plan.name} now · ${usd(price)}`,
    keep: "Keep my free month",
    note: "Uses the card you added.",
    success: `You’re on ${plan.name}`,
    paid: `Paid today. It renews from today. You can add ${more} now.`,
  };
}
