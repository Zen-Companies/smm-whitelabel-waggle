import "server-only";
import * as Sentry from "@sentry/nextjs";
import { writeAudit } from "@/lib/audit";
import type { RoamClient, RoamTarget } from "@/lib/roam";
import type { ServiceClient } from "@/lib/supabase/service";
import {
  afterFailedPost,
  FLOOD_WINDOW_MS,
  planDelivery,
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

export { FLOOD_LIMIT_PER_HOUR, MAX_POST_ATTEMPTS } from "./delivery";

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
  /** Time left in the minute job; the offer check's fetch never runs past it. Unset: 20 s. */
  remainingMs?: () => number;
  /** Jason's Roam user id: his daily summary goes only here. Unset: no summary is sent. */
  jasonUserId?: string;
}

/** The summary reads a few tables and posts once; it needs this much of the minute job left. */
export const SUMMARY_MIN_REMAINING_MS = 15_000;

export interface FunnelSweepSummary {
  queued: number;
  sent: number;
  rolledUp: number;
  failed: number;
  /** The hourly offer check's verdict; absent when it didn't run this minute. */
  offer?: "ok" | "drift" | "unknown" | "error";
  /** Jason's daily summary; absent when it wasn't attempted (no Jason id, or no time left). */
  summary?: "sent" | "not_due" | "off" | "failed";
  off?: true;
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

async function queueNewDropOffs(
  db: ServiceClient,
  appUrl: string,
  now: Date,
  startedAt: Date,
): Promise<number> {
  const facts = await loadOwnerFacts(db, { since: new Date(startedAt.getTime() - DAY_MS) });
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

async function deliverQueued(
  deps: FunnelSweepDeps & { roam: RoamClient },
  now: Date,
): Promise<Pick<FunnelSweepSummary, "sent" | "rolledUp" | "failed">> {
  const { db, roam, target } = deps;
  const out = { sent: 0, rolledUp: 0, failed: 0 };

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
    if (!deps.shouldContinue()) {
      stopped = true;
      break;
    }
    const text = textOf(row);
    try {
      if (text === null) throw new Error("funnel alert has no text");
      await roam.post(target, text, row.id);
    } catch (e) {
      out.failed++;
      lastError = errorText(e);
      const { error: failError } = await db
        .from("funnel_alerts")
        .update({ ...afterFailedPost(row.attempts), last_error: lastError })
        .eq("id", row.id);
      if (failError)
        throw new Error(`funnel-watch: recording a failure failed: ${failError.message}`);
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
  if (!stopped && rollUp.length > 0 && !deps.shouldContinue()) stopped = true;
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
  out: { rolledUp: number; failed: number },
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
  if (deps.remainingMs && deps.remainingMs() < SUMMARY_MIN_REMAINING_MS) return null;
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

  const startedAt = await readStateAt(db, STARTED_AT);
  if (startedAt === null) {
    // First run: start watching from now. Drop-offs already in the data are never alerted on.
    await writeStateAt(db, STARTED_AT, now);
    return { queued: 0, sent: 0, rolledUp: 0, failed: 0 };
  }

  const queued = await queueNewDropOffs(db, deps.appUrl, now, startedAt);
  // Before delivery, so a change of verdict goes out this same minute.
  const offer = deps.shouldContinue() ? await runOfferCheck({ ...deps, now }) : "skipped";
  const delivered = await deliverQueued({ ...deps, roam }, now);
  const summary = await runDailySummary(deps, now);
  return {
    queued,
    ...delivered,
    ...(offer === "skipped" ? {} : { offer }),
    ...(summary === null ? {} : { summary }),
  };
}
