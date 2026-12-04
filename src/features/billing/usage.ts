import "server-only";
import { monthStart } from "@/lib/llm/spend";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  accountAllowance,
  applyPlanSettings,
  canAddBrand,
  canConnectAnother,
  isPaidPlanId,
  replyAllowance,
  type Plan,
  type PlanId,
  UNCOUNTED_FILTER,
} from "./plans";
import { orgAccess, type OrgAccess } from "./access";
import { tryAutoTopUp } from "./auto-top-up";
import { loadBilling, loadFreePlan, loadTopUps, type BillingRecord } from "./billing-store";
import { getStripe } from "./stripe-client";
import { replyLimit, type ReplyLimit } from "./reply-limit";
import { planIsLive } from "./subscription";

// Plan limits in the app (Pricing Bible). 19 Nov: every organization without a paid plan is on
// Free (1 account, 100 replies, "Ask me first" only), so limits are on unless staff switch them
// off. Organizations holding a test brand are never limited.

/** Staff switch for plan limits (one row, no brand). On unless a row switches it off (19 Nov). */
export const PLANS_FLAG = "billing.plans";

export async function planLimitsOn(db: ServiceClient): Promise<boolean> {
  const { data } = await db
    .from("feature_flags")
    .select("enabled")
    .eq("key", PLANS_FLAG)
    .is("tenant_id", null)
    .maybeSingle();
  return data?.enabled !== false;
}

/**
 * The plans as the app uses them: the code's defaults with what staff set on Staff → Plans
 * (plan_settings, 18 Nov).
 */
export async function loadPlans(db: ServiceClient): Promise<Record<PlanId, Plan>> {
  const { data, error } = await db
    .from("plan_settings")
    .select(
      "plan, brands_limit, accounts, replies, team, auto_reply, leads_flagged, follow_ups, for_sale",
    );
  if (error) throw new Error(`billing: reading plan settings failed: ${error.message}`);
  return applyPlanSettings(data ?? []);
}

export interface OrgPlan {
  plan: PlanId;
  /** What this plan includes now (defaults with Staff → Plans). */
  details: Plan;
  extraAccounts: number;
  topUpsThisMonth: number;
  carriedReplies: number;
  /**
   * In its free month (Stripe trialing). The free month is the full plan (Jason, 30 Nov): the
   * plan's accounts, extras and top-ups as on any plan; nothing is charged until the first bill.
   */
  freeMonth: boolean;
}

/** Pure: an organization's plan id: its live paid plan, else Free (19 Nov). */
export function orgPlanId(bill: { status: string | null; plan: string | null } | null): PlanId {
  return bill && planIsLive(bill.status) && isPaidPlanId(bill.plan) ? bill.plan : "free";
}

/** Whether the organization holds a test brand (Staff → Brands): never limited. */
export async function hasTestBrand(db: ServiceClient, orgId: string): Promise<boolean> {
  const { count } = await db
    .from("tenants")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("is_test", true);
  return (count ?? 0) > 0;
}

/**
 * The organization's plan (the organization owns the bill, decided 10 Nov), from its Stripe
 * subscription as the webhook stored it (trialing, active or past due). Without one it's on Free
 * (19 Nov). Null only for an organization holding a test brand: nothing is limited there.
 */
export async function loadOrgPlan(
  db: ServiceClient,
  orgId: string,
  now: Date = new Date(),
): Promise<OrgPlan | null> {
  const bill = await loadBilling(db, orgId);
  const id = orgPlanId(bill);
  if (id === "free") {
    if (await hasTestBrand(db, orgId)) return null;
    return {
      plan: "free",
      details: (await loadPlans(db)).free,
      extraAccounts: 0,
      topUpsThisMonth: 0,
      carriedReplies: 0,
      freeMonth: false,
    };
  }
  if (!bill) return null;
  const details = (await loadPlans(db))[id];
  const topUps = await loadTopUps(db, orgId, details.replies, now);
  return {
    plan: id,
    details,
    extraAccounts: bill.extra_accounts,
    topUpsThisMonth: topUps.thisMonth,
    carriedReplies: topUps.carried,
    freeMonth: bill.status === "trialing",
  };
}

/**
 * Whether the organization may use Waggle (no Free plan, 30 Nov; access.ts says how it's
 * decided). Never locked: organizations with the Free plan, a test brand, plan limits switched
 * off, or no Stripe on this server (nothing to pay with).
 */
export async function loadOrgAccess(
  db: ServiceClient,
  orgId: string,
): Promise<{ access: OrgAccess; bill: BillingRecord | null; freePlan: boolean }> {
  const [bill, freePlan] = await Promise.all([loadBilling(db, orgId), loadFreePlan(db, orgId)]);
  if (freePlan) return { access: { open: true }, bill, freePlan };
  const exempt = !getStripe() || !(await planLimitsOn(db)) || (await hasTestBrand(db, orgId));
  return { access: orgAccess({ freePlan, exempt, bill }), bill, freePlan };
}

/**
 * AI replies this month across the given brands: replies Waggle wrote that were sent (decided
 * 17 Nov: only sent ones count; the owner's own never do), from the first of the month, UTC.
 */
export async function countAiReplies(
  db: ServiceClient,
  tenantIds: string[],
  now: Date,
): Promise<number> {
  if (tenantIds.length === 0) return 0;
  const { count, error } = await db
    .from("drafts")
    .select("id", { count: "exact", head: true })
    .in("tenant_id", tenantIds)
    .eq("owner_written", false)
    .gte("sent_at", monthStart(now).toISOString());
  if (error) throw new Error(`billing: counting replies failed: ${error.message}`);
  return count ?? 0;
}

/** The organization's reply limit this month, or null when it has no plan. */
export async function loadReplyLimit(
  db: ServiceClient,
  orgId: string,
  now: Date,
): Promise<{ plan: OrgPlan; limit: ReplyLimit } | null> {
  const plan = await loadOrgPlan(db, orgId, now);
  if (!plan) return null;
  const { data: brands, error } = await db
    .from("tenants")
    .select("id")
    .eq("organization_id", orgId);
  if (error) throw new Error(`billing: listing brands failed: ${error.message}`);
  const used = await countAiReplies(
    db,
    (brands ?? []).map((b) => b.id),
    now,
  );
  const allowance = replyAllowance(plan.details, {
    thisMonth: plan.topUpsThisMonth,
    carriedReplies: plan.carriedReplies,
  });
  return { plan, limit: replyLimit(used, allowance, now) };
}

/**
 * For drafting: whether this brand's organization is out of AI replies this month. False while
 * plan limits are off or the organization has no plan. At the limit only drafting pauses; the
 * message comes to the owner like at the AI spend cap.
 */
export async function replyLimitReached(
  db: ServiceClient,
  tenantId: string,
  now: Date,
): Promise<boolean> {
  if (!(await planLimitsOn(db))) return false;
  const { data: tenant } = await db
    .from("tenants")
    .select("organization_id")
    .eq("id", tenantId)
    .maybeSingle();
  if (!tenant?.organization_id) return false;
  // No plan and no Free plan (a new organization's free month ended unpaid): Waggle stops
  // answering until a plan starts (board B, 30 Nov). Messages still arrive in the Inbox.
  if (!(await loadOrgAccess(db, tenant.organization_id)).access.open) return true;
  const status = await loadReplyLimit(db, tenant.organization_id, now);
  if (status?.limit.level !== "reached") return false;
  // Automatic top-up, when the owner turned it on: 200 more, then check again.
  if (!(await tryAutoTopUp(db, tenant.organization_id, now, status.plan.details.replies)))
    return true;
  const after = await loadReplyLimit(db, tenant.organization_id, now);
  return after?.limit.level === "reached";
}

async function planForBrand(
  db: ServiceClient,
  tenantId: string,
): Promise<{ orgId: string; plan: OrgPlan } | null> {
  if (!(await planLimitsOn(db))) return null;
  const { data: tenant } = await db
    .from("tenants")
    .select("organization_id")
    .eq("id", tenantId)
    .maybeSingle();
  if (!tenant?.organization_id) return null;
  const plan = await loadOrgPlan(db, tenant.organization_id);
  return plan ? { orgId: tenant.organization_id, plan } : null;
}

/**
 * Whether the organization is on Free with limits on (19 Nov): its limits open the upgrade
 * screen instead of offering an add-on.
 */
export async function orgOnFree(db: ServiceClient, orgId: string): Promise<boolean> {
  if (!(await planLimitsOn(db))) return false;
  // Only organizations with the Free plan (30 Nov): a new one without a plan is locked instead.
  if (!(await loadFreePlan(db, orgId))) return false;
  return (await loadOrgPlan(db, orgId))?.plan === "free";
}

/**
 * A paid plan is on: Solo, Team or Business, live (its free month counts). Read from the stored
 * bill, so it's what Stripe's last stored event (or the checkout's return) said (quiet accounts,
 * part 3: the saved posts are scheduled once this is true).
 */
export async function orgOnPaidPlan(db: ServiceClient, orgId: string): Promise<boolean> {
  const bill = await loadBilling(db, orgId);
  return !!bill && planIsLive(bill.status) && isPaidPlanId(bill.plan);
}

/**
 * For Connect, once the plan's accounts are all in use: which refusal shows. "free": Free's
 * upgrade pop-up (as before). "plan": the "accounts all in use" line (add an extra), in the free
 * month too (Jason, 30 Nov: the 4th account is an extra, nothing charged until the first bill).
 */
export async function accountLimitKind(db: ServiceClient, orgId: string): Promise<"free" | "plan"> {
  return (await orgOnFree(db, orgId)) ? "free" : "plan";
}

/**
 * For Connect: whether the organization's plan has room for one more account (its plan's
 * accounts plus extras, counted across its brands). True while plan limits are off or there's
 * no plan.
 */
export async function roomForAnotherAccount(db: ServiceClient, tenantId: string): Promise<boolean> {
  const found = await planForBrand(db, tenantId);
  if (!found) return true;
  return canConnectAnother(
    await activeAccountsInOrg(db, found.orgId),
    accountAllowance(found.plan.details, found.plan.extraAccounts),
  );
}

/** Active social accounts across every brand of the organization (phone and SMS don't count). */
export async function activeAccountsInOrg(db: ServiceClient, orgId: string): Promise<number> {
  const { data: brands } = await db.from("tenants").select("id").eq("organization_id", orgId);
  const ids = (brands ?? []).map((b) => b.id);
  if (!ids.length) return 0;
  const { count } = await db
    .from("social_accounts")
    .select("id", { count: "exact", head: true })
    .in("tenant_id", ids)
    .eq("status", "active")
    .not("platform", "in", UNCOUNTED_FILTER);
  return count ?? 0;
}

/**
 * For setup's Connect on Free (23 Nov): what Free and Solo connect, and whether every account
 * Free connects is already in use across the organization's brands. Null when the organization
 * isn't on Free (or plan limits are off).
 */
export async function freeAccountsFull(
  db: ServiceClient,
  orgId: string,
): Promise<{ accounts: number; soloAccounts: number; full: boolean } | null> {
  if (!(await planLimitsOn(db))) return null;
  const plan = await loadOrgPlan(db, orgId);
  if (plan?.plan !== "free") return null;
  const [plans, connected] = await Promise.all([loadPlans(db), activeAccountsInOrg(db, orgId)]);
  return {
    accounts: plan.details.accounts,
    soloAccounts: plans.solo.accounts,
    full: !canConnectAnother(connected, accountAllowance(plan.details, plan.extraAccounts)),
  };
}

/**
 * For "Reply on its own": Free approves every reply; Solo and up may let Waggle answer regular
 * questions on its own (19 Nov). True while plan limits are off or there's no plan.
 */
export async function planAllowsAutoReply(db: ServiceClient, tenantId: string): Promise<boolean> {
  const found = await planForBrand(db, tenantId);
  return !found || found.plan.details.features.autoReply;
}

async function planForOrg(db: ServiceClient, orgId: string): Promise<OrgPlan | null> {
  if (!(await planLimitsOn(db))) return null;
  return loadOrgPlan(db, orgId);
}

/**
 * For Add a brand: whether the organization's plan has room for one more brand, and its limit
 * for the message. Room while plan limits are off, there's no plan, or no limit is set.
 */
export async function roomForAnotherBrand(
  db: ServiceClient,
  orgId: string,
): Promise<{ ok: true } | { ok: false; limit: number; plan: string }> {
  const plan = await planForOrg(db, orgId);
  if (!plan) return { ok: true };
  const limit = plan.details.brands;
  const { count } = await db
    .from("tenants")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .is("offboarded_at", null);
  if (canAddBrand(count ?? 0, limit)) return { ok: true };
  return { ok: false, limit: limit!, plan: plan.details.name };
}

/**
 * For Invite: team members and roles come with Business and Team (decided 17 Nov). True while
 * plan limits are off or there's no plan.
 */
export async function planAllowsTeam(db: ServiceClient, orgId: string): Promise<boolean> {
  const plan = await planForOrg(db, orgId);
  return !plan || plan.details.features.team;
}

/**
 * For follow-ups for quiet leads (Business and Team, 18 Nov): whether the brand's plan includes
 * them. True while plan limits are off or there's no plan.
 */
export async function planAllowsFollowUps(db: ServiceClient, tenantId: string): Promise<boolean> {
  const found = await planForBrand(db, tenantId);
  return !found || found.plan.details.features.followUps;
}
