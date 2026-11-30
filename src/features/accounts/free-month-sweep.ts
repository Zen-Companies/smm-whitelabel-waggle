import "server-only";
import * as Sentry from "@sentry/nextjs";
import { planLimitsOn, releaseDue, type AccessBill } from "@/features/billing";
import { JOB_EXTERNAL_TIMEOUT_MS } from "@/lib/jobs";
import { getPlatformPause } from "@/lib/social/platform-pause";
import type { SocialProvider } from "@/lib/social/types";
import type { ServiceClient } from "@/lib/supabase/service";
import { handleAccountDisconnected } from "./events";

// No Free plan for new sign-ups (approved 30 Nov), the jobs route step. Accounts are removed from
// Zernio through the SocialProvider, so they stop costing, GRACE_DAYS (3) after access ended:
// - a new organization's free month that ended unpaid (the first charge failed, or it was
//   cancelled): never organizations with the Free plan;
// - a paid plan that ended (paid at least once, then cancelled or its payments failed until Stripe
//   ended the subscription, ended_at): any organization, legacy Free ones too (access.ts,
//   releaseDue, says why).
// Answers, messages and history stay. Paying or restarting within the grace makes the plan live
// again: nothing is touched.
// Idempotent: only active accounts are removed, and an organization done is marked
// (org_billing.accounts_released_at) until a plan is live again. Ids only in logs (rule 10).

export interface FreeMonthSweepDeps {
  db: ServiceClient;
  social: () => SocialProvider;
  now?: Date;
  shouldContinue: () => boolean;
  /** Organizations read per run (default 25). */
  limit?: number;
}

export interface FreeMonthSweepSummary {
  off?: true;
  checked: number;
  released: number;
  disconnected: number;
  failed: number;
}

/** Statuses after which access ended: unpaid (a free month's failed first charge), or ended. */
const ENDED_STATUSES = ["past_due", "unpaid", "paused", "canceled", "incomplete_expired"];

export async function sweepEndedFreeMonths(
  deps: FreeMonthSweepDeps,
): Promise<FreeMonthSweepSummary> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  const summary: FreeMonthSweepSummary = { checked: 0, released: 0, disconnected: 0, failed: 0 };
  // Plan limits off: nobody is locked, so nothing is removed either.
  if (!(await planLimitsOn(db))) return { ...summary, off: true };
  const { data: bills, error } = await db
    .from("org_billing")
    .select(
      "organization_id, status, plan, trial_ends_at, stripe_subscription_id, first_paid_at, ended_at",
    )
    .is("accounts_released_at", null)
    .in("status", ENDED_STATUSES)
    .order("updated_at", { ascending: true })
    .limit(deps.limit ?? 25);
  if (error) throw new Error(`free month sweep: reading bills failed: ${error.message}`);
  if (!bills?.length) return summary;

  const { data: orgs, error: orgErr } = await db
    .from("organizations")
    .select("id, free_plan")
    .in(
      "id",
      bills.map((b) => b.organization_id),
    );
  if (orgErr) throw new Error(`free month sweep: reading organizations failed: ${orgErr.message}`);
  const freePlan = new Map((orgs ?? []).map((o) => [o.id, o.free_plan]));

  for (const b of bills) {
    if (!deps.shouldContinue()) break;
    const bill: AccessBill = b;
    // An organization that can't be read counts as Free (only an ended paid plan is removed).
    if (!releaseDue({ freePlan: freePlan.get(b.organization_id) ?? true, bill, now })) continue;
    // Zernio paused on our side: nothing can be removed now; the next run tries again.
    if (await getPlatformPause(db)) break;
    summary.checked += 1;
    try {
      const r = await releaseOrg(
        deps,
        b.organization_id,
        now,
        b.first_paid_at ? "paid_plan_ended" : "free_month_unpaid",
      );
      summary.disconnected += r.disconnected;
      summary.failed += r.failed;
      if (r.failed === 0) summary.released += 1;
    } catch (e) {
      summary.failed += 1;
      Sentry.captureException(e, { extra: { orgId: b.organization_id, step: "free-month-sweep" } });
    }
  }
  return summary;
}

async function releaseOrg(
  deps: FreeMonthSweepDeps,
  orgId: string,
  now: Date,
  reason: "free_month_unpaid" | "paid_plan_ended",
): Promise<{ disconnected: number; failed: number }> {
  const { db } = deps;
  const { data: brands, error: bErr } = await db
    .from("tenants")
    .select("id")
    .eq("organization_id", orgId);
  if (bErr) throw new Error(`reading brands failed: ${bErr.message}`);
  const tenantIds = (brands ?? []).map((t) => t.id);
  const { data: accounts, error: aErr } = tenantIds.length
    ? await db
        .from("social_accounts")
        .select("id, tenant_id, zernio_account_id")
        .in("tenant_id", tenantIds)
        .eq("status", "active")
    : { data: [], error: null };
  if (aErr) throw new Error(`reading accounts failed: ${aErr.message}`);

  let disconnected = 0;
  let failed = 0;
  for (const a of accounts ?? []) {
    try {
      // Removed from Zernio first (it stops costing). Already gone there counts as done.
      await deps.social().disconnectAccount({
        accountId: a.zernio_account_id,
        signal: AbortSignal.timeout(JOB_EXTERNAL_TIMEOUT_MS),
      });
    } catch (e) {
      failed += 1;
      Sentry.captureException(e, { extra: { orgId, accountId: a.id, step: "free-month-sweep" } });
      continue;
    }
    // Marked removed on purpose (no "reconnect" email or banner for an account they didn't lose
    // by accident); its waiting items pause; audited (rule 11) as a system action.
    await handleAccountDisconnected(db, {
      tenantId: a.tenant_id,
      zernioAccountId: a.zernio_account_id,
      disconnectionType: "plan_ended",
      reason,
      actor: "system",
      byOwner: true,
    });
    disconnected += 1;
  }

  // Done for this ending once nothing failed; a failure is tried again on the next run.
  if (failed === 0) {
    const { error } = await db
      .from("org_billing")
      .update({ accounts_released_at: now.toISOString() })
      .eq("organization_id", orgId)
      .is("accounts_released_at", null);
    if (error) throw new Error(`marking the organization failed: ${error.message}`);
  }
  const { error: auditErr } = await db.from("organization_audit").insert({
    organization_id: orgId,
    action: "billing.free_month_accounts_released",
    actor: "system",
    details: { reason, disconnected, failed },
  });
  if (auditErr) throw new Error(`organization_audit insert failed: ${auditErr.message}`);
  return { disconnected, failed };
}
