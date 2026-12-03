import "server-only";
import * as Sentry from "@sentry/nextjs";
import { writeAudit } from "@/lib/audit";
import type { RoamClient, RoamTarget } from "@/lib/roam";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  afterFailedPost,
  FLOOD_WINDOW_MS,
  planDelivery,
  POST_MIN_REMAINING_MS,
  rollupKey,
  shouldRollUp,
} from "./delivery";
import { DROP_OFF_KINDS, detectDropOffs, type DropOffKind } from "./detect";
import { loadOwnerFacts } from "./facts";
import { formatAlert, formatRollup } from "./format";
import { checkOfferDrift } from "./offer";
import { sendDailySummary } from "./summary";

// Funnel drop-off alerts (4 Dec): the minute job's pass. Detect new drop-offs, queue each once in
// the funnel_alerts outbox (subject_key is unique), then post the queue to Roam under the flood
// guard. Roam may ignore idempotencyKey, so the outbox is the only dedupe: a row is posted until
// it is marked sent. Ids and kinds in logs and audit rows only, never message text (rule 10).

export { FLOOD_LIMIT_PER_HOUR, MAX_POST_ATTEMPTS, POST_MIN_REMAINING_MS } from "./delivery";

export interface FunnelSweepDeps {
  db: ServiceClient;
  /** null when alerts are off (FUNNEL_ALERTS unset or no ROAM_API_KEY): nothing is read or written. */
  roam: RoamClient | null;
  target: RoamTarget;
  appUrl: string;
  now?: Date;
  shouldContinue: () => boolean;
  /** The offer check's fetch (tests); the global fetch otherwise. */
  fetchImpl?: typeof fetch;
  /**
   * Time left in the minute job. The sweep, each Roam post, the summary and the offer check's
   * fetch start only with enough of it left. Unset (tests): no time limit.
   */
  remainingMs?: () => number;
  /** Jason's Roam user id: his daily summary goes only here. Unset: no summary is sent. */
  jasonUserId?: string;
}

// Time budget (the minute job has 60 s; this sweep runs last, on what the other steps left).
// Each Roam post needs POST_MIN_REMAINING_MS (8 s timeout + 5 s margin, delivery.ts).
/** Below this the whole sweep is skipped, detection included; the queue waits for next minute. */
export const SWEEP_MIN_REMAINING_MS = 20_000;
/** The summary reads a few tables (about 5 s), then posts once: 18 s. */
export const SUMMARY_MIN_REMAINING_MS = POST_MIN_REMAINING_MS + 5_000;
/**
 * How far back the owner facts reach: past the free month (D7, around day 30), and never more,
 * so the minute job's reads stop growing with the watcher's age.
 */
export const FACTS_WINDOW_MS = 45 * 24 * 60 * 60_000;
/** D3 fires when a scan finishes; scans that finished longer ago than this are not recounted. */
export const MISSED_COUNT_WINDOW_MS = 2 * 24 * 60 * 60_000;

export interface FunnelSweepSummary {
  queued: number;
  sent: number;
  rolledUp: number;
  failed: number;
  /** The hourly offer check's verdict; absent when it didn't run this minute. */
  offer?: "ok" | "drift" | "unknown" | "error";
  /** Jason's daily summary; absent when it wasn't attempted (no Jason id, or no time left). */
  summary?: "sent" | "not_due" | "off" | "failed" | "deferred";
  off?: true;
  /** Less than SWEEP_MIN_REMAINING_MS was left: nothing was read or posted this minute. */
  skipped?: "no_time";
}

const STARTED_AT = "started_at";
const ROLLUP_AT = "rollup_at";
const DAY_MS = 24 * 60 * 60_000;
/** Queued rows read per run (their ids go in one `.in()` filter, so the URL stays short). */
const QUEUE_READ_LIMIT = 150;

const isKind = (k: string): k is DropOffKind => (DROP_OFF_KINDS as readonly string[]).includes(k);

async function readStateAt(db: ServiceClient, key: string): Promise<Date | null> {
  const { data, error } = await db
    .from("funnel_watch_state")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  if (error) throw new Error(`funnel-watch: reading ${key} failed: ${error.message}`);
  const value = data?.value;
  const at =
    value && typeof value === "object" && !Array.isArray(value) && typeof value.at === "string"
      ? Date.parse(value.at)
      : NaN;
  return Number.isNaN(at) ? null : new Date(at);
}

async function writeStateAt(db: ServiceClient, key: string, at: Date): Promise<void> {
  const { error } = await db
    .from("funnel_watch_state")
    .upsert({ key, value: { at: at.toISOString() }, updated_at: at.toISOString() });
  if (error) throw new Error(`funnel-watch: writing ${key} failed: ${error.message}`);
}

/** The facts window's start: a day before the watcher started, but never more than 45 days ago. */
export function factsSince(startedAt: Date, now: Date): Date {
  return new Date(Math.max(startedAt.getTime() - DAY_MS, now.getTime() - FACTS_WINDOW_MS));
}

/** Scans that finished from here on get their missed messages counted (D3 can still fire). */
export function missedSince(startedAt: Date, now: Date): Date {
  return new Date(Math.max(startedAt.getTime(), now.getTime() - MISSED_COUNT_WINDOW_MS));
}

async function queueNewDropOffs(
  db: ServiceClient,
  appUrl: string,
  now: Date,
  startedAt: Date,
): Promise<number> {
  const facts = await loadOwnerFacts(db, {
    since: factsSince(startedAt, now),
    missedSince: missedSince(startedAt, now),
  });
  const dropOffs = detectDropOffs(facts, now, startedAt);
  if (dropOffs.length === 0) return 0;

  const { data: inserted, error } = await db
    .from("funnel_alerts")
    .upsert(
      dropOffs.map((d) => ({
        kind: d.kind,
        subject_key: d.subjectKey,
        organization_id: d.facts.organizationId,
        tenant_id: d.facts.tenantId,
        user_id: d.facts.userId,
        // Formatted once, so delivery never reloads facts.
        payload: { text: formatAlert(d, appUrl, now) },
      })),
      { onConflict: "subject_key", ignoreDuplicates: true },
    )
    .select("id, kind, subject_key, tenant_id");
  if (error) throw new Error(`funnel-watch: queuing alerts failed: ${error.message}`);

  for (const row of inserted ?? []) {
    // audit_log.tenant_id is required: an owner with no business yet has no row to attach it to.
    if (!row.tenant_id) continue;
    await writeAudit(db, {
      tenantId: row.tenant_id,
      action: "funnel_alert.queued",
      actor: "system",
      details: { alertId: row.id, kind: row.kind, subjectKey: row.subject_key },
    });
  }
  return inserted?.length ?? 0;
}

interface QueuedRow {
  id: string;
  kind: string;
  payload: unknown;
}

function textOf(row: QueuedRow): string | null {
  const p = row.payload;
  return p && typeof p === "object" && "text" in p && typeof p.text === "string" ? p.text : null;
}

/** Roam's error message carries the HTTP status only (see lib/roam); keep it short anyway. */
const errorText = (e: unknown): string =>
  (e instanceof Error ? e.message : "unknown error").slice(0, 300);

/** Time left in the minute job; unlimited when the caller gives no clock (tests). */
const timeLeft = (deps: FunnelSweepDeps): number => deps.remainingMs?.() ?? Infinity;

/** Whether one more Roam post fits: the caller's own check, then the post's timeout and margin. */
const canPost = (deps: FunnelSweepDeps): boolean =>
  deps.shouldContinue() && timeLeft(deps) >= POST_MIN_REMAINING_MS;

type Delivery = Pick<FunnelSweepSummary, "sent" | "rolledUp" | "failed"> & {
  /** A Roam post failed this run: nothing else is posted until next minute. */
  roamDown: boolean;
};

async function deliverQueued(
  deps: FunnelSweepDeps & { roam: RoamClient },
  now: Date,
): Promise<Delivery> {
  const { db, roam, target } = deps;
  const out = { sent: 0, rolledUp: 0, failed: 0, roamDown: false };

  const { data: queued, error } = await db
    .from("funnel_alerts")
    .select("id, kind, payload, attempts")
    .eq("status", "queued")
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(QUEUE_READ_LIMIT);
  if (error) throw new Error(`funnel-watch: reading the queue failed: ${error.message}`);
  if (!queued?.length) return out;

  const windowStart = new Date(now.getTime() - FLOOD_WINDOW_MS).toISOString();
  const { count, error: countError } = await db
    .from("funnel_alerts")
    .select("id", { count: "exact", head: true })
    .eq("status", "sent")
    .gte("sent_at", windowStart);
  if (countError)
    throw new Error(`funnel-watch: counting sent alerts failed: ${countError.message}`);

  const plan = planDelivery({
    queued,
    sentInLastHour: count ?? 0,
    rollupAt: await readStateAt(db, ROLLUP_AT),
    now,
  });

  let stopped = false;
  let lastError: string | null = null;
  for (const row of plan.post) {
    if (!canPost(deps)) {
      stopped = true;
      break;
    }
    const text = textOf(row);
    let failure: unknown = null;
    let roamFailed = false;
    if (text === null) {
      failure = new Error("funnel alert has no text");
    } else {
      try {
        await roam.post(target, text, row.id);
      } catch (e) {
        failure = e;
        roamFailed = true;
      }
    }
    if (failure !== null) {
      out.failed++;
      lastError = errorText(failure);
      const { error: failError } = await db
        .from("funnel_alerts")
        .update({ ...afterFailedPost(row.attempts), last_error: lastError })
        .eq("id", row.id);
      if (failError)
        throw new Error(`funnel-watch: recording a failure failed: ${failError.message}`);
      if (roamFailed) {
        // Circuit breaker: a Roam outage costs one timeout a minute, not one per row. The rest
        // stay queued (attempts untouched) for next minute.
        out.roamDown = true;
        stopped = true;
        break;
      }
      continue;
    }
    const { error: sentError } = await db
      .from("funnel_alerts")
      .update({ status: "sent", sent_at: now.toISOString(), last_error: null })
      .eq("id", row.id);
    if (sentError)
      throw new Error(`funnel-watch: marking an alert sent failed: ${sentError.message}`);
    out.sent++;
  }

  // Only drop-offs fold into a roll-up; an offer alert past the limit waits for the window.
  const rollUp = plan.rollUp.filter((r) => isKind(r.kind));
  if (!stopped && rollUp.length > 0 && !canPost(deps)) stopped = true;
  if (shouldRollUp({ rollUpCount: rollUp.length, stoppedEarly: stopped })) {
    await postRollup(deps, rollUp, now, out);
  }
  if (out.failed > 0) {
    // Ids and statuses only, never the alert text (rule 10).
    Sentry.captureMessage(`funnel alerts: ${out.failed} posts failed`, {
      level: "warning",
      extra: { failed: out.failed, lastStatus: lastError },
    });
  }
  return out;
}

/**
 * One roll-up for the rows past the hour's limit. rollup_at is written first, so a crash or a
 * retry can never post a second roll-up this hour; if the post fails, that hour's roll-up is
 * lost and the rows stay queued for normal delivery.
 */
async function postRollup(
  deps: FunnelSweepDeps & { roam: RoamClient },
  rows: readonly QueuedRow[],
  now: Date,
  out: { rolledUp: number; failed: number; roamDown: boolean },
): Promise<void> {
  const { db, roam, target } = deps;
  const counts: Partial<Record<DropOffKind, number>> = {};
  for (const row of rows) {
    if (isKind(row.kind)) counts[row.kind] = (counts[row.kind] ?? 0) + 1;
  }
  await writeStateAt(db, ROLLUP_AT, now);
  try {
    await roam.post(target, formatRollup(counts), rollupKey(now));
  } catch {
    out.failed++;
    out.roamDown = true;
    return;
  }
  const { error } = await db
    .from("funnel_alerts")
    .update({ status: "rolled_up" })
    .in(
      "id",
      rows.map((r) => r.id),
    )
    .eq("status", "queued");
  if (error) throw new Error(`funnel-watch: marking the roll-up failed: ${error.message}`);
  out.rolledUp = rows.length;
}

/** The offer check never blocks drop-off delivery: a failure is reported and the sweep goes on. */
async function runOfferCheck(
  deps: FunnelSweepDeps,
): Promise<"ok" | "drift" | "unknown" | "skipped" | "error"> {
  try {
    return await checkOfferDrift(deps);
  } catch (e) {
    Sentry.captureException(e);
    return "error";
  }
}

/** Never throws: a failed summary is reported (no text) and the sweep goes on. */
async function runDailySummary(
  deps: FunnelSweepDeps,
  now: Date,
): Promise<NonNullable<FunnelSweepSummary["summary"]> | null> {
  const { jasonUserId } = deps;
  if (!jasonUserId) return null;
  if (timeLeft(deps) < SUMMARY_MIN_REMAINING_MS) return null;
  try {
    return await sendDailySummary({ ...deps, now, jasonUserId });
  } catch (e) {
    Sentry.captureException(e);
    return "failed";
  }
}

export async function sweepFunnelAlerts(deps: FunnelSweepDeps): Promise<FunnelSweepSummary> {
  const { db, roam } = deps;
  if (roam === null) return { queued: 0, sent: 0, rolledUp: 0, failed: 0, off: true };
  const now = deps.now ?? new Date();
  const noTime = (): FunnelSweepSummary => ({
    queued: 0,
    sent: 0,
    rolledUp: 0,
    failed: 0,
    skipped: "no_time",
  });
  // The lowest-priority step of the minute job: with little time left, it waits a minute.
  if (timeLeft(deps) < SWEEP_MIN_REMAINING_MS) return noTime();

  const startedAt = await readStateAt(db, STARTED_AT);
  if (startedAt === null) {
    // First run: start watching from now. Drop-offs already in the data are never alerted on.
    await writeStateAt(db, STARTED_AT, now);
    return { queued: 0, sent: 0, rolledUp: 0, failed: 0 };
  }

  // Detection is the sweep's heaviest read: checked again right before it.
  if (timeLeft(deps) < SWEEP_MIN_REMAINING_MS) return noTime();
  const queued = await queueNewDropOffs(db, deps.appUrl, now, startedAt);
  // Before delivery, so a change of verdict goes out this same minute. Its fetch is bounded by
  // itself: at most 20 s and always 10 s (OFFER_DEADLINE_MARGIN_MS) before the run's end, so
  // after it the posts below still check that 13 s are left.
  const offer = deps.shouldContinue() ? await runOfferCheck({ ...deps, now }) : "skipped";
  const { roamDown, ...delivered } = await deliverQueued({ ...deps, roam }, now);
  // Roam just failed: the summary would most likely fail too (and lose the day), so it waits.
  const summary = roamDown ? null : await runDailySummary(deps, now);
  return {
    queued,
    ...delivered,
    ...(offer === "skipped" ? {} : { offer }),
    ...(summary === null ? {} : { summary }),
  };
}
