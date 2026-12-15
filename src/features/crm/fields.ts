// The contact fields one event sends (Walter's rule: every field, every time). Pure: the loader
// (snapshot.ts) gathers the facts, this turns them into HighLevel's strings.

import { PLANS, isPlanId } from "@/features/billing";
import {
  readableDay,
  referralRewardedFields,
  type CrmAccountField,
  type CrmConnectField,
  type CrmEvent,
  type CrmField,
  type CrmReadField,
} from "@/lib/crm";

export interface CrmSnapshot {
  event: CrmEvent;
  eventAt: Date;
  /** Event-only details from the queue row. */
  details: Record<string, unknown>;
  business: string;
  /** Waggle's plan id while the plan is live, else null. */
  planId: string | null;
  status: string | null;
  trialEndsAt: string | null;
  /** The Owner's time zone (org_billing.time_zone); null: US Eastern. */
  timeZone?: string | null;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  accountsConnected: number;
  repliesUsed: number | null;
  replyLimit: number | null;
  resetsOn: Date | null;
  daysInactive: number;
  /** payment_failed: where to pay the unpaid invoice (Stripe's hosted page, else Your plan). */
  payLink?: string | null;
}

/**
 * HighLevel's plan words: solo, team ($99), business (custom price). Careful: Waggle's ids are swapped
 * for the two upper plans (id `business` is shown as Team, id `team` as Business), so the
 * name decides, never the id.
 */
export function crmPlan(planId: string | null | undefined): string {
  return planId && isPlanId(planId) ? PLANS[planId].name.toLowerCase() : "";
}

const day = (v: string | Date | null | undefined) => {
  if (!v) return "";
  const d = typeof v === "string" ? new Date(v) : v;
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
};

const iso = (v: string | null) => {
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
};

/** When access ends: the period's (or trial's) end once a cancel is asked for or done. */
function endsOn(s: CrmSnapshot): string {
  // The plan was kept (30 Nov): nothing ends, even if a new cancel was asked for since.
  if (s.event === "cancel_undone") return "";
  const ending = s.cancelAtPeriodEnd || s.status === "canceled" || s.event === "trial_expired";
  if (!ending) return "";
  return day(
    s.status === "trialing" ? (s.trialEndsAt ?? s.periodEnd) : (s.periodEnd ?? s.trialEndsAt),
  );
}

const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");

/** `connect_failed` only (Fix 1, 24 Nov): what stopped the connect. */
function connectFields(s: CrmSnapshot): Partial<Record<CrmConnectField, string>> {
  // connect_nudge (15 Dec): why they left without connecting, and the platform if they tried.
  if (s.event === "connect_nudge") {
    return {
      waggle_connect_nudge: text(s.details.nudge_reason),
      waggle_connect_platform: text(s.details.connect_platform),
    };
  }
  if (s.event !== "connect_failed") return {};
  return {
    waggle_connect_platform: text(s.details.connect_platform),
    waggle_connect_error: text(s.details.connect_error),
    waggle_connect_fixable: text(s.details.connect_fixable) || "unknown",
    waggle_connect_in_app: text(s.details.connect_in_app) || "no",
  };
}

/** `email_changed` and `account_deleted` only (30 Nov): the address before, the removal day. */
function accountFields(s: CrmSnapshot): Partial<Record<CrmAccountField, string>> {
  if (s.event === "email_changed") return { waggle_old_email: text(s.details.old_email) };
  if (s.event === "account_deleted") return { waggle_deleted_on: day(text(s.details.deleted_on)) };
  return {};
}

/** `read_answers` only (quiet accounts, 4 Dec): the reading questions' answers and the path. */
function readFields(s: CrmSnapshot): Partial<Record<CrmReadField, string>> {
  if (s.event !== "read_answers") return {};
  return crmReadFields(s.details);
}

/**
 * Pure: the waggle_read_* fields from a `read_answers` event's details. Sent fields only (no
 * trigger tag): one event per tap would otherwise start Walter's workflow up to 4 times.
 */
export function crmReadFields(details: unknown): Record<CrmReadField, string> {
  const d = (details && typeof details === "object" ? details : {}) as Record<string, unknown>;
  return {
    waggle_read_want: text(d.want),
    waggle_read_want_state: text(d.want_state),
    waggle_read_often: text(d.often),
    waggle_read_reach: text(d.reach),
    waggle_read_path: text(d.path),
  };
}

export function crmFields(
  s: CrmSnapshot,
): Record<CrmField, string> &
  Partial<Record<CrmConnectField, string>> &
  Partial<Record<CrmAccountField, string>> &
  Partial<Record<CrmReadField, string>> {
  return {
    ...connectFields(s),
    ...accountFields(s),
    ...readFields(s),
    waggle_event: s.event,
    waggle_event_at: s.eventAt.toISOString(),
    // referral_rewarded names the plan its month was applied to (queued with the event).
    waggle_plan: crmPlan(
      s.event === "referral_rewarded" && text(s.details.plan) ? text(s.details.plan) : s.planId,
    ),
    waggle_from_plan: crmPlan(text(s.details.from_plan)),
    // The founding offer is retired (Pricing Bible, 24 Nov): always "false", kept because
    // Walter's workflow expects every field on every event.
    waggle_founding: "false",
    // "December 24" for an email, and the exact time for HighLevel's own reminder (25 Nov).
    waggle_trial_ends: readableDay(s.trialEndsAt, s.timeZone ?? undefined),
    waggle_trial_ends_at: iso(s.trialEndsAt),
    waggle_ends_on: endsOn(s),
    waggle_platform: text(s.details.platform),
    waggle_accounts_connected: String(s.accountsConnected),
    waggle_days_inactive: String(
      typeof s.details.days_inactive === "number" ? s.details.days_inactive : s.daysInactive,
    ),
    waggle_replies_used: s.repliesUsed === null ? "" : String(s.repliesUsed),
    waggle_reply_limit: s.replyLimit === null ? "" : String(s.replyLimit),
    waggle_resets_on: day(s.resetsOn),
    waggle_business: s.business,
    ...(s.event === "referral_rewarded"
      ? referralRewardedFields(s.details)
      : referralRewardedFields({})),
    waggle_pay_link: s.event === "payment_failed" ? (s.payLink ?? "") : "",
  };
}
