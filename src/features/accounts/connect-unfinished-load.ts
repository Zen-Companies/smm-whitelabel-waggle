import "server-only";
import * as Sentry from "@sentry/nextjs";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";
import { reconcileConnectedAccounts } from "./connect-reconcile";
import { CONNECT_ABANDON_AFTER_MS } from "./connect-trace";
import { unfinishedConnect, unfinishedTimers, type UnfinishedConnect } from "./connect-unfinished";

/**
 * "Didn't finish?" (26 Nov): the brand's latest connect try still open (no outcome, platform not
 * connected, under 2 hours old), read with the signed-in user's client (members read their own
 * brand's rows). The 1-minute wait runs in the browser (`showInMs`), so a page opened 20 seconds
 * after the try still shows the note at the minute. Never stops the page: on an error, no note.
 */
export async function loadUnfinishedConnect(
  supabase: SupabaseClient<Database>,
  tenantId: string,
  connectedPlatforms: readonly string[],
  now: Date = new Date(),
): Promise<UnfinishedConnect | null> {
  const since = new Date(now.getTime() - CONNECT_ABANDON_AFTER_MS).toISOString();
  const { data, error } = await supabase
    .from("connect_attempts")
    .select("id, platform, started_at, outcome, came_back_at, owner_reason")
    .eq("tenant_id", tenantId)
    .gte("started_at", since)
    .order("started_at", { ascending: false })
    .limit(50);
  if (error) {
    Sentry.captureException(new Error(`connect_attempts read failed: ${error.message}`), {
      extra: { tenantId },
    });
    return null;
  }
  const tries = (data ?? []).map((r) => ({
    id: r.id,
    platform: r.platform,
    startedAt: r.started_at,
    outcome: r.outcome,
    cameBackAt: r.came_back_at,
    ownerReason: r.owner_reason,
  }));
  const open = unfinishedConnect(tries, connectedPlatforms, now, 0);
  if (!open) return null;
  return {
    id: open.id,
    platform: open.platform,
    ...unfinishedTimers(open, now),
    ask: !!open.cameBackAt && !open.ownerReason,
  };
}

/**
 * Finished somewhere else (board RPhoneConnectRescue, F1, approved 9 Dec): before "Didn't finish?"
 * shows on setup's Connect step or Settings › Connected accounts, a try still open (no outcome,
 * under 2 hours old) may have finished in the platform's app, another browser or on a computer.
 * Asks Zernio for the business's accounts (reconcileConnectedAccounts: at most once every 15 s per
 * business, held in the database) so an account that's there shows as connected, not as a retry.
 * Call it before reading the accounts. Never stops the page: on an error, nothing changes.
 */
export async function reconcileOpenConnect(
  tenantId: string,
  now: Date = new Date(),
): Promise<void> {
  const db = getServiceClient();
  try {
    const since = new Date(now.getTime() - CONNECT_ABANDON_AFTER_MS).toISOString();
    const { count, error } = await db
      .from("connect_attempts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .is("outcome", null)
      .gte("started_at", since);
    if (error) throw new Error(`connect_attempts open read failed: ${error.message}`);
    if (!count) return;
    await reconcileConnectedAccounts({ db, social: getSocialProvider, now }, tenantId);
  } catch (e) {
    Sentry.captureException(e, { extra: { tenantId, step: "reconcile_open_connect" } });
  }
}
