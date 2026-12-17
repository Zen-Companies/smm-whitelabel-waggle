// Fix 1: record every connect (24 Nov). The connect_attempts rows: one when a sign-in starts,
// closed by the return, by the account arriving (webhook or reconcile), or by the sweep after
// 2 hours. Failed, accountless and abandoned ones are audited and told to the CRM
// (connect_failed, at most once per brand + platform per 6 hours); one nobody came back from is
// told after 5 minutes already (18 Dec). Database writes only.

import * as Sentry from "@sentry/nextjs";
import { writeAudit } from "@/lib/audit";
import { queueCrmEvent } from "@/lib/crm";
import type { Json } from "@/lib/supabase/database.types";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  abandonedBefore,
  auditActionFor,
  classifyUserAgent,
  CONNECT_EARLY_AFTER_MS,
  CONNECT_FAILED_CRM_GAP_MS,
  connectFailedDetails,
  earlyAlerts,
  mayQueueConnectFailed,
  returnOutcome,
  storedUserAgent,
  type ConnectOutcomeKind,
  type ConnectReturn,
} from "./connect-trace";
import type { ClientDetails } from "./connect-device";
import {
  comeBackDecision,
  stuckPlatforms,
  STUCK_WINDOW_MS,
  type OwnerReasonInput,
  type Stuck,
} from "./connect-insight";

/** Look this far back for the attempt an arriving account closes. */
const CONNECTED_LOOKBACK_MS = 24 * 60 * 60 * 1000;

type AttemptRow = {
  id: string;
  tenant_id: string;
  organization_id: string | null;
  user_id: string | null;
  platform: string;
  error: string | null;
  error_reason: string | null;
  error_message: string | null;
  is_user_fixable: boolean | null;
  stage: string | null;
  user_agent_class: string | null;
  zernio_request_id: string | null;
};

const ATTEMPT_COLUMNS =
  "id, tenant_id, organization_id, user_id, platform, error, error_reason, error_message, is_user_fixable, stage, user_agent_class, zernio_request_id";

/** What the start knows besides the platform (owner's request, 8 Dec). */
export interface StartDetails {
  /** The device, parsed from the user agent plus the browser's payload. */
  client: ClientDetails | null;
  /** The screen the connect started from (originScreen). */
  originScreen: string | null;
  firstAccount: boolean | null;
  /** Time on the screen before the tap (the browser's, best effort). */
  msOnScreen: number | null;
  /** Whether Zernio's branded welcome screen was asked for. */
  welcomeScreen: boolean | null;
}

/** The organization's plan and its status, e.g. "solo · trialing"; null when none is set. */
async function planLabel(db: ServiceClient, organizationId: string | null): Promise<string | null> {
  if (!organizationId) return null;
  const { data } = await db
    .from("org_billing")
    .select("plan, status")
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (!data?.plan && !data?.status) return null;
  return [data.plan, data.status].filter(Boolean).join(" · ").slice(0, 60);
}

/** A sign-in is starting (where account_connect_started is audited). Returns the row id. */
export async function recordConnectStart(
  db: ServiceClient,
  input: {
    tenantId: string;
    organizationId: string | null;
    userId: string;
    platform: string;
    mode: string;
    userAgent: string | null;
    details?: StartDetails;
    now?: Date;
  },
): Promise<string> {
  const d = input.details;
  // Earlier tries for this platform (any outcome) and the plan: extras, never a reason to fail.
  const [earlier, plan] = await Promise.all([
    db
      .from("connect_attempts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", input.tenantId)
      .eq("platform", input.platform)
      .then((r) => (r.error ? null : (r.count ?? 0))),
    planLabel(db, input.organizationId).catch(() => null),
  ]);
  const ms = d?.msOnScreen;
  const { data, error } = await db
    .from("connect_attempts")
    .insert({
      tenant_id: input.tenantId,
      organization_id: input.organizationId,
      user_id: input.userId,
      platform: input.platform,
      mode: input.mode,
      started_at: (input.now ?? new Date()).toISOString(),
      user_agent_class: classifyUserAgent(input.userAgent),
      user_agent: storedUserAgent(input.userAgent),
      client: d?.client ? (d.client as unknown as Json) : null,
      origin_screen: d?.originScreen?.slice(0, 40) ?? null,
      first_account: d?.firstAccount ?? null,
      try_number: earlier,
      ms_on_screen_before_tap:
        typeof ms === "number" && Number.isFinite(ms) && ms >= 0
          ? Math.min(Math.round(ms), 2_147_483_647)
          : null,
      plan,
      welcome_screen: d?.welcomeScreen ?? null,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`connect_attempts insert failed: ${error?.message}`);
  return data.id;
}

/** Never let the trace stop a connect: failures go to Sentry only (ids, no text). */
export async function traceQuietly(work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (err) {
    Sentry.captureException(err, { tags: { area: "connect-trace" } });
  }
}

/**
 * Stuck (8 Dec): the business's unfinished tries on this platform in the last 7 days (abandoned,
 * or came back without finishing) with no success after them, when 2 or more and the platform
 * isn't connected now; else null.
 */
export async function stuckOn(
  db: ServiceClient,
  tenantId: string,
  platform: string,
  now: Date,
): Promise<Stuck | null> {
  const since = new Date(now.getTime() - STUCK_WINDOW_MS).toISOString();
  const [{ data, error }, { count }] = await Promise.all([
    db
      .from("connect_attempts")
      .select("platform, started_at, outcome, returned_at, came_back_at, owner_reason")
      .eq("tenant_id", tenantId)
      .eq("platform", platform)
      .gte("started_at", since)
      .order("started_at", { ascending: false })
      .limit(50),
    db
      .from("social_accounts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("platform", platform)
      .eq("status", "active"),
  ]);
  if (error) throw new Error(`connect_attempts stuck lookup failed: ${error.message}`);
  const tries = (data ?? []).map((t) => ({
    platform: t.platform,
    startedAt: t.started_at,
    outcome: t.outcome,
    returnedAt: t.returned_at,
    cameBackAt: t.came_back_at,
    ownerReason: t.owner_reason,
  }));
  return stuckPlatforms(tries, now, (count ?? 0) > 0 ? [platform] : [])[0] ?? null;
}

/** Stuck or not, audited when stuck; never stops the report (errors go to Sentry). */
async function stuckQuietly(db: ServiceClient, row: AttemptRow, now: Date): Promise<Stuck | null> {
  try {
    const stuck = await stuckOn(db, row.tenant_id, row.platform, now);
    if (stuck) {
      await writeAudit(db, {
        tenantId: row.tenant_id,
        action: "account_connect_stuck",
        actor: "system",
        details: {
          attemptId: row.id,
          platform: row.platform,
          tries: stuck.tries,
          cameBack: stuck.cameBack,
          reasons: stuck.reasons,
        },
      });
    }
    return stuck;
  } catch (err) {
    Sentry.captureException(err, { tags: { area: "connect-trace" } });
    return null;
  }
}

/** The audit row and the CRM event for a failed, accountless or abandoned attempt. */
async function reportProblem(
  db: ServiceClient,
  row: AttemptRow,
  outcome: ConnectOutcomeKind,
  actor: string,
  now: Date,
): Promise<void> {
  const action = auditActionFor(outcome);
  if (!action) return;
  await writeAudit(db, {
    tenantId: row.tenant_id,
    action,
    actor,
    details: {
      attemptId: row.id,
      platform: row.platform,
      outcome,
      error: row.error,
      errorReason: row.error_reason,
      errorMessage: row.error_message,
      isUserFixable: row.is_user_fixable,
      stage: row.stage,
      zernioRequestId: row.zernio_request_id,
      userAgentClass: row.user_agent_class,
    },
  });
  // Stuck (8 Dec): an abandoned try that makes 2 or more unfinished tries on the platform in 7
  // days. Staff see it in Customers; the CRM hears "stuck" instead of "abandoned".
  const stuck = outcome === "abandoned" ? await stuckQuietly(db, row, now) : null;
  if (!row.user_id) return;
  const userId = row.user_id;
  // At most once per brand + platform per 6 hours (stuck counts on its own).
  await traceQuietly(async () => {
    let lastQuery = db
      .from("crm_events")
      .select("created_at")
      .eq("event", "connect_failed")
      .eq("details->>tenant_id", row.tenant_id)
      .eq("details->>platform", row.platform);
    if (stuck) lastQuery = lastQuery.eq("details->>connect_error", "stuck");
    // A real answer (an error, no account) isn't held back by the early "nobody came back yet".
    else if (outcome !== "abandoned") lastQuery = lastQuery.is("details->>early", null);
    const { data: last, error } = await lastQuery
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`crm: connect_failed lookup failed: ${error.message}`);
    if (!mayQueueConnectFailed(last?.created_at ?? null, now)) return;
    await queueCrmEvent(db, {
      event: "connect_failed",
      userId,
      orgId: row.organization_id,
      details: {
        tenant_id: row.tenant_id,
        ...connectFailedDetails({
          platform: row.platform,
          outcome,
          error: row.error,
          isUserFixable: row.is_user_fixable,
          userAgentClass: row.user_agent_class,
          stuck: !!stuck,
        }),
        ...(stuck ? { connect_tries: String(stuck.tries) } : {}),
      },
      dedupeKey: stuck ? `connect_stuck:${row.id}` : `connect_failed:${row.id}`,
    });
  });
}

/**
 * Came back (8 Dec): the Waggle page is visible again with this business's latest try on the
 * platform still open and nothing back. Marks the first come-back only (came_back_at, away_ms);
 * the outcome stays open for the sweep. Only the caller's own business's try. Returns the try and
 * how long they were away, or null when there's nothing to record.
 */
export async function recordCameBack(
  db: ServiceClient,
  input: { tenantId: string; userId: string; platform: string; now?: Date },
): Promise<{ attemptId: string; awayMs: number } | null> {
  const now = input.now ?? new Date();
  const { data: open, error } = await db
    .from("connect_attempts")
    .select("id, started_at, outcome, returned_at, came_back_at")
    .eq("tenant_id", input.tenantId)
    .eq("platform", input.platform)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`connect_attempts lookup failed: ${error.message}`);
  if (!open) return null;
  const decision = comeBackDecision(
    {
      startedAt: open.started_at,
      outcome: open.outcome,
      returnedAt: open.returned_at,
      cameBackAt: open.came_back_at,
    },
    now,
  );
  if (!decision.record) return null;
  const { data: updated, error: updateError } = await db
    .from("connect_attempts")
    .update({ came_back_at: now.toISOString(), away_ms: decision.awayMs })
    .eq("id", open.id)
    .eq("tenant_id", input.tenantId)
    .is("outcome", null)
    .is("returned_at", null)
    .is("came_back_at", null)
    .select("id");
  if (updateError) throw new Error(`connect_attempts update failed: ${updateError.message}`);
  if (!updated?.length) return null; // another tab or the return got there first
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "account_connect_came_back",
    actor: input.userId,
    details: { attemptId: open.id, platform: input.platform, awayMs: decision.awayMs },
  });
  return { attemptId: open.id, awayMs: decision.awayMs };
}

/**
 * "What happened?" (8 Dec): the owner's answer on their own business's try that didn't finish
 * (still open or abandoned, nothing back), once. The note stays on the try only, never in the
 * audit row. Returns whether it was saved.
 */
export async function recordOwnerReason(
  db: ServiceClient,
  input: { tenantId: string; userId: string; answer: OwnerReasonInput; now?: Date },
): Promise<boolean> {
  const now = input.now ?? new Date();
  const { answer } = input;
  const { data, error } = await db
    .from("connect_attempts")
    .update({
      owner_reason: answer.reason,
      owner_note: answer.note,
      owner_reason_at: now.toISOString(),
    })
    .eq("id", answer.attemptId)
    .eq("tenant_id", input.tenantId)
    .is("owner_reason", null)
    .is("returned_at", null)
    .or("outcome.is.null,outcome.eq.abandoned")
    .select("id, platform");
  if (error) throw new Error(`connect_attempts reason failed: ${error.message}`);
  const row = data?.[0];
  if (!row) return false;
  await writeAudit(db, {
    tenantId: input.tenantId,
    action: "connect_reason_given",
    actor: input.userId,
    details: {
      attemptId: row.id,
      platform: row.platform,
      reason: answer.reason,
      withNote: answer.note !== null,
    },
  });
  return true;
}

/**
 * The sign-in came back (any page with the connect's params). Closes the brand's most recent
 * open attempt for that platform with the outcome and every error field Zernio sent. A repeat
 * (a reload) finds nothing open and does nothing. Returns the outcome, or null.
 */
export async function recordConnectReturn(
  db: ServiceClient,
  input: {
    tenantId: string;
    userId: string;
    ret: ConnectReturn;
    userAgent: string | null;
    now?: Date;
  },
): Promise<ConnectOutcomeKind | null> {
  const now = input.now ?? new Date();
  const { ret } = input;
  const { data: open, error } = await db
    .from("connect_attempts")
    .select("id, user_agent_class")
    .eq("tenant_id", input.tenantId)
    .eq("platform", ret.platform)
    .is("outcome", null)
    .is("returned_at", null)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`connect_attempts lookup failed: ${error.message}`);
  if (!open) return null;

  const { count } = await db
    .from("social_accounts")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", input.tenantId)
    .eq("platform", ret.platform)
    .eq("status", "active");
  const outcome = returnOutcome(ret, (count ?? 0) > 0);

  const { data: updated, error: updateError } = await db
    .from("connect_attempts")
    .update({
      returned_at: now.toISOString(),
      outcome,
      outcome_at: now.toISOString(),
      error: ret.error,
      error_reason: ret.errorReason,
      error_message: ret.errorMessage,
      is_user_fixable: ret.isUserFixable,
      stage: ret.stage,
      step: ret.step,
      platform_error: ret.platformError,
      zernio_request_id: ret.requestId,
      zernio_account_id: ret.accountId,
      zernio_profile_id: ret.profileId,
      connect_token: ret.connectToken,
      // The start's browser is the one that matters; the return's fills a gap only.
      ...(open.user_agent_class
        ? {}
        : {
            user_agent_class: classifyUserAgent(input.userAgent),
            user_agent: storedUserAgent(input.userAgent),
          }),
    })
    .eq("id", open.id)
    .is("outcome", null)
    .select(ATTEMPT_COLUMNS);
  if (updateError) throw new Error(`connect_attempts update failed: ${updateError.message}`);
  const row = updated?.[0] as AttemptRow | undefined;
  if (!row) return null; // another request closed it first
  await reportProblem(db, row, outcome, input.userId, now);
  return outcome;
}

/**
 * The account arrived (webhook, reconcile, health check): the brand's most recent attempt for
 * the platform in the last day that isn't closed as connected or failed becomes connected.
 */
export async function markConnectConnected(
  db: ServiceClient,
  input: { tenantId: string; platform: string; zernioAccountId: string; now?: Date },
): Promise<void> {
  const now = input.now ?? new Date();
  const since = new Date(now.getTime() - CONNECTED_LOOKBACK_MS).toISOString();
  const { data: open, error } = await db
    .from("connect_attempts")
    .select("id")
    .eq("tenant_id", input.tenantId)
    .eq("platform", input.platform)
    .gte("started_at", since)
    .or("outcome.is.null,outcome.in.(returned_without_account,abandoned)")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`connect_attempts lookup failed: ${error.message}`);
  if (!open) return;
  await db
    .from("connect_attempts")
    .update({
      outcome: "connected",
      outcome_at: now.toISOString(),
      zernio_account_id: input.zernioAccountId,
    })
    .eq("id", open.id);
}

/**
 * Every minute (jobs route): a sign-in nobody came back from in 5 minutes is told to the CRM then
 * (connect_failed, "abandoned"), once per try and within the same 6 hours per brand + platform.
 * The try itself stays open until the 2-hour sweep, which says nothing more about it unless it's
 * stuck. Returns how many were queued.
 */
export async function alertUnfinishedConnects(
  db: ServiceClient,
  now: Date = new Date(),
  opts: { tenantId?: string } = {},
): Promise<number> {
  let query = db
    .from("connect_attempts")
    .select("id, tenant_id, organization_id, user_id, platform, user_agent_class, started_at")
    .is("outcome", null)
    .is("returned_at", null)
    .not("user_id", "is", null)
    .gte("started_at", abandonedBefore(now).toISOString())
    .lte("started_at", new Date(now.getTime() - CONNECT_EARLY_AFTER_MS).toISOString())
    .order("started_at", { ascending: false })
    .limit(200);
  if (opts.tenantId) query = query.eq("tenant_id", opts.tenantId);
  const { data: open, error } = await query;
  if (error) throw new Error(`connect early: lookup failed: ${error.message}`);
  if (!open?.length) return 0;

  const tenants = [...new Set(open.map((t) => t.tenant_id))];
  const [tries, accounts, told] = await Promise.all([
    db
      .from("connect_attempts")
      .select("tenant_id, started_at")
      .in("tenant_id", tenants)
      .gte("started_at", abandonedBefore(now).toISOString())
      .order("started_at", { ascending: false })
      .limit(1000),
    db
      .from("social_accounts")
      .select("tenant_id, platform")
      .in("tenant_id", tenants)
      .eq("status", "active"),
    db
      .from("crm_events")
      .select("created_at, details")
      .eq("event", "connect_failed")
      .in("details->>tenant_id", tenants)
      .gte("created_at", new Date(now.getTime() - CONNECT_FAILED_CRM_GAP_MS).toISOString())
      .order("created_at", { ascending: false })
      .limit(1000),
  ]);
  const failed = tries.error ?? accounts.error ?? told.error;
  if (failed) throw new Error(`connect early: facts lookup failed: ${failed.message}`);

  const latest = new Map<string, string>();
  for (const t of tries.data ?? []) {
    if (!latest.has(t.tenant_id)) latest.set(t.tenant_id, t.started_at);
  }
  const connected = new Set((accounts.data ?? []).map((a) => `${a.tenant_id}:${a.platform}`));
  const lastTold = new Map<string, string>();
  for (const e of told.data ?? []) {
    const d = e.details as { tenant_id?: string; platform?: string } | null;
    const key = `${d?.tenant_id}:${d?.platform}`;
    if (!lastTold.has(key)) lastTold.set(key, e.created_at);
  }

  const due = new Set(
    earlyAlerts(
      open.map((t) => ({
        id: t.id,
        tenantId: t.tenant_id,
        platform: t.platform,
        startedAt: t.started_at,
      })),
      latest,
      connected,
      now,
    ).map((t) => t.id),
  );
  let queued = 0;
  for (const row of open) {
    const last = lastTold.get(`${row.tenant_id}:${row.platform}`) ?? null;
    if (!due.has(row.id) || !row.user_id || !mayQueueConnectFailed(last, now)) continue;
    const userId = row.user_id;
    await traceQuietly(async () => {
      await queueCrmEvent(db, {
        event: "connect_failed",
        userId,
        orgId: row.organization_id,
        details: {
          tenant_id: row.tenant_id,
          ...connectFailedDetails({
            platform: row.platform,
            outcome: "abandoned",
            error: null,
            isUserFixable: null,
            userAgentClass: row.user_agent_class,
          }),
          early: true,
        },
        dedupeKey: `connect_early:${row.id}`,
      });
      queued += 1;
    });
  }
  return queued;
}

/** Sweep (jobs route): attempts with no return after 2 hours are abandoned. */
export async function sweepAbandonedConnects(
  db: ServiceClient,
  now: Date = new Date(),
): Promise<number> {
  const { data: due, error } = await db
    .from("connect_attempts")
    .select("id")
    .is("outcome", null)
    .is("returned_at", null)
    .lt("started_at", abandonedBefore(now).toISOString())
    .order("started_at")
    .limit(100);
  if (error) throw new Error(`connect_attempts sweep failed: ${error.message}`);
  let marked = 0;
  for (const { id } of due ?? []) {
    const { data: updated } = await db
      .from("connect_attempts")
      .update({ outcome: "abandoned", outcome_at: now.toISOString() })
      .eq("id", id)
      .is("outcome", null)
      .select(ATTEMPT_COLUMNS);
    const row = updated?.[0] as AttemptRow | undefined;
    if (!row) continue;
    await reportProblem(db, row, "abandoned", "system", now);
    marked += 1;
  }
  return marked;
}
