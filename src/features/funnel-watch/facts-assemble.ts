import { z } from "zod";
import type { Json } from "@/lib/supabase/database.types";

// Funnel drop-off alerts (4 Dec): everything the detectors need about one recent sign-up, put
// together from rows `loadOwnerFacts` (facts.ts) has already read. Pure, no I/O. Ids, times and
// labels only; never a customer's message text (rule 10).

/** Organizations never alerted on (our own and a partner's test accounts), besides the rules below. */
export const FUNNEL_IGNORED_ORG_IDS: ReadonlySet<string> = new Set([
  "50a831c3-195f-4daf-80dd-c1fb4ff479f1",
  "e4d284e1-a45c-47d3-9526-0aa6d62f674f",
]);

const INTERNAL_EMAIL_DOMAIN = "@zencompaniesinc.com";

/** The one "not a real owner" rule: staff, our email domain, an ignored org, or a test business. */
export function isInternalOwner(o: {
  isStaff: boolean;
  email: string;
  organizationId: string | null;
  hasTestTenant: boolean;
}): boolean {
  return (
    o.isStaff ||
    o.email.toLowerCase().endsWith(INTERNAL_EMAIL_DOMAIN) ||
    (o.organizationId !== null && FUNNEL_IGNORED_ORG_IDS.has(o.organizationId)) ||
    o.hasTestTenant
  );
}

export interface OwnerFacts {
  userId: string;
  organizationId: string | null;
  tenantId: string | null;
  business: string | null;
  plan: string | null;
  source: {
    utmSource: string | null;
    utmCampaign: string | null;
    utmContent: string | null;
  } | null;
  /** journey signup_done.at */
  signedUpAt: string;
  /** first connect_attempts.started_at */
  connectStartedAt: string | null;
  /** first connect_attempts outcome 'connected', its outcome_at */
  connectedAt: string | null;
  /** first catch_ups.finished_at for the tenant */
  scanFinishedAt: string | null;
  /** missed_messages for the tenant; null before the scan finishes, or when it wasn't counted */
  missedCount: number | null;
  /** tenants.setup_passed_at is set (finished, skipped, finish later, or the first connect) */
  setupPassed: boolean;
  /** tenants.setup_done_at is set: the owner finished setup (audit `setup_finished`) */
  setupDone: boolean;
  setupScreen: string | null;
  /** latest of journey_steps.at and the owner's own audit_log.created_at */
  lastActivityAt: string;
  /** latest journey checkout_opened.at */
  checkoutOpenedAt: string | null;
  /** latest audit billing.checkout_expired */
  checkoutExpiredAt: string | null;
  /** latest journey card_added.at */
  cardAddedAt: string | null;
  /** org_billing.status */
  billingStatus: string | null;
  /** latest journey trial_canceled.at */
  trialCanceledAt: string | null;
  /** org_billing.updated_at when pay_link_invoice is set and first_paid_at is null */
  firstChargeFailedAt: string | null;
  isInternal: boolean;
}

/** The rows `assembleOwnerFacts` works from (what facts.ts reads). */
export interface OwnerFactRows {
  /** signup_done steps at or after `since`. */
  signups: { user_id: string; at: string }[];
  /** All journey steps of those people. */
  steps: { user_id: string; step: string; at: string }[];
  /** organization_members with role owner. */
  orgOwners: { organization_id: string; user_id: string; created_at: string }[];
  /** tenant_members with role owner. */
  tenantOwners: { tenant_id: string; user_id: string; created_at: string }[];
  /** Their businesses, and every business of their organizations. */
  tenants: {
    id: string;
    name: string;
    organization_id: string | null;
    setup_screen: string | null;
    setup_done_at: string | null;
    setup_passed_at: string | null;
    is_test: boolean;
    created_at: string;
    offboarded_at: string | null;
  }[];
  attempts: {
    tenant_id: string;
    outcome: string | null;
    started_at: string;
    outcome_at: string | null;
  }[];
  catchUps: { tenant_id: string; finished_at: string | null }[];
  /** Missed-message counts, one per business counted (facts.ts counts only where D3 can fire). */
  missedCounts: { tenant_id: string; count: number }[];
  bills: {
    organization_id: string;
    plan: string | null;
    status: string | null;
    pay_link_invoice: string | null;
    first_paid_at: string | null;
    updated_at: string;
  }[];
  /** The owners' own audit rows, and billing.checkout_expired rows of their businesses. */
  audits: { tenant_id: string; actor: string; action: string; created_at: string }[];
  /** crm_events `signed_up` (details.utm is the first-touch cookie, a JSON string). */
  signedUpEvents: { user_id: string; details: Json }[];
  staffUserIds: string[];
  /** Login email per user id. */
  emails: ReadonlyMap<string, string>;
}

const max = (a: string | null, b: string | null): string | null =>
  a === null ? b : b === null ? a : Date.parse(b) > Date.parse(a) ? b : a;
const min = (a: string | null, b: string | null): string | null =>
  a === null ? b : b === null ? a : Date.parse(b) < Date.parse(a) ? b : a;

const UtmJson = z
  .string()
  .transform((s, ctx) => {
    try {
      return JSON.parse(s) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "not JSON" });
      return z.NEVER;
    }
  })
  .pipe(
    z.object({
      utm_source: z.string().optional(),
      utm_campaign: z.string().optional(),
      utm_content: z.string().optional(),
    }),
  );

/** The first-touch campaign of a `signed_up` event, or null when it's missing or invalid. */
export function sourceOfSignup(details: Json | undefined): OwnerFacts["source"] {
  if (!details || typeof details !== "object" || Array.isArray(details)) return null;
  const parsed = UtmJson.safeParse(details.utm);
  if (!parsed.success) return null;
  return {
    utmSource: parsed.data.utm_source ?? null,
    utmCampaign: parsed.data.utm_campaign ?? null,
    utmContent: parsed.data.utm_content ?? null,
  };
}

function groupBy<T>(rows: readonly T[], key: (r: T) => string | null): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (k === null) continue;
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
}

const byOldest = (a: { created_at: string }, b: { created_at: string }) =>
  Date.parse(a.created_at) - Date.parse(b.created_at);

/** One entry per owner signed up in the window, newest sign-up first. */
export function assembleOwnerFacts(rows: OwnerFactRows): OwnerFacts[] {
  const signedUpAt = new Map<string, string>();
  for (const s of rows.signups)
    signedUpAt.set(s.user_id, min(signedUpAt.get(s.user_id) ?? null, s.at)!);

  const stepsBy = groupBy(rows.steps, (s) => s.user_id);
  const orgOwnersBy = groupBy([...rows.orgOwners].sort(byOldest), (o) => o.user_id);
  const tenantOwnersBy = groupBy([...rows.tenantOwners].sort(byOldest), (o) => o.user_id);
  const tenantOf = new Map(rows.tenants.map((t) => [t.id, t]));
  const tenantsByOrg = groupBy(rows.tenants, (t) => t.organization_id);
  const attemptsBy = groupBy(rows.attempts, (a) => a.tenant_id);
  const catchUpsBy = groupBy(rows.catchUps, (c) => c.tenant_id);
  const missedOf = new Map(rows.missedCounts.map((m) => [m.tenant_id, m.count]));
  const billOf = new Map(rows.bills.map((b) => [b.organization_id, b]));
  const actorAudits = groupBy(rows.audits, (a) => a.actor);
  const expiredBy = groupBy(
    rows.audits.filter((a) => a.action === "billing.checkout_expired"),
    (a) => a.tenant_id,
  );
  const signedUpEventOf = new Map(rows.signedUpEvents.map((e) => [e.user_id, e]));
  const staff = new Set(rows.staffUserIds);

  const out: OwnerFacts[] = [];
  for (const [userId, signedUp] of signedUpAt) {
    // The business: their organization's first live one, else the first they own outright.
    // Their organization is the oldest one they own that holds a business: the personal one the
    // tenant_members trigger makes first can be left empty when brands move to another.
    const ownTenants = (tenantOwnersBy.get(userId) ?? []).flatMap(
      (m) => tenantOf.get(m.tenant_id) ?? [],
    );
    const ownedOrgs = orgOwnersBy.get(userId) ?? [];
    let organizationId: string | null =
      ownedOrgs.find((o) => tenantsByOrg.has(o.organization_id))?.organization_id ??
      ownTenants[0]?.organization_id ??
      ownedOrgs[0]?.organization_id ??
      null;
    const candidates = organizationId ? (tenantsByOrg.get(organizationId) ?? []) : ownTenants;
    const tenant =
      [...candidates].sort(
        (a, b) =>
          Number(a.offboarded_at !== null) - Number(b.offboarded_at !== null) || byOldest(a, b),
      )[0] ?? null;
    organizationId ??= tenant?.organization_id ?? null;
    const tenantId = tenant?.id ?? null;
    const orgTenantIds = organizationId
      ? (tenantsByOrg.get(organizationId) ?? []).map((t) => t.id)
      : tenantId
        ? [tenantId]
        : [];

    const steps = stepsBy.get(userId) ?? [];
    const lastStep = (step: string) =>
      steps.filter((s) => s.step === step).reduce<string | null>((m, s) => max(m, s.at), null);

    const attempts = tenantId ? (attemptsBy.get(tenantId) ?? []) : [];
    const scanFinishedAt = tenantId
      ? (catchUpsBy.get(tenantId) ?? []).reduce<string | null>(
          (m, c) => min(m, c.finished_at),
          null,
        )
      : null;
    const bill = organizationId ? billOf.get(organizationId) : undefined;
    const email = rows.emails.get(userId)?.toLowerCase() ?? "";

    const lastActivityAt = [
      ...steps.map((s) => s.at),
      ...(actorAudits.get(userId) ?? []).map((a) => a.created_at),
    ].reduce<string>((m, at) => max(m, at)!, signedUp);

    out.push({
      userId,
      organizationId,
      tenantId,
      business: tenant?.name ?? null,
      plan: bill?.plan ?? null,
      source: sourceOfSignup(signedUpEventOf.get(userId)?.details),
      signedUpAt: signedUp,
      connectStartedAt: attempts.reduce<string | null>((m, a) => min(m, a.started_at), null),
      connectedAt: attempts
        .filter((a) => a.outcome === "connected")
        .reduce<string | null>((m, a) => min(m, a.outcome_at), null),
      scanFinishedAt,
      missedCount: tenantId && scanFinishedAt ? (missedOf.get(tenantId) ?? null) : null,
      // Passed is not done: the first connect always marks setup passed (accounts/events.ts),
      // and D4 watches exactly the step after it, setup_finished (setup_done_at).
      setupPassed: tenant ? tenant.setup_passed_at !== null : false,
      setupDone: tenant ? tenant.setup_done_at !== null : false,
      setupScreen: tenant?.setup_screen ?? null,
      lastActivityAt,
      checkoutOpenedAt: lastStep("checkout_opened"),
      checkoutExpiredAt: orgTenantIds
        .flatMap((id) => expiredBy.get(id) ?? [])
        .reduce<string | null>((m, a) => max(m, a.created_at), null),
      cardAddedAt: lastStep("card_added"),
      billingStatus: bill?.status ?? null,
      trialCanceledAt: lastStep("trial_canceled"),
      firstChargeFailedAt:
        bill && bill.pay_link_invoice !== null && bill.first_paid_at === null
          ? bill.updated_at
          : null,
      isInternal: isInternalOwner({
        isStaff: staff.has(userId),
        email,
        organizationId,
        hasTestTenant: orgTenantIds.some((id) => tenantOf.get(id)?.is_test === true),
      }),
    });
  }
  return out.sort((a, b) => Date.parse(b.signedUpAt) - Date.parse(a.signedUpAt));
}
