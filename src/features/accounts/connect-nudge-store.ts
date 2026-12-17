import "server-only";
import { queueCrmEvent } from "@/lib/crm";
import type { ServiceClient } from "@/lib/supabase/service";
import { joinsATeam, NUDGE_AFTER_MS, NUDGE_LOOKBACK_MS, nudgeReason } from "./connect-nudge";

/** At most this many nudges a run (the CRM sweep, every 15 minutes). */
const PER_RUN = 50;

/**
 * connect_nudge (board "Connect friction", approved 15 Dec): queues one HighLevel event for each
 * new owner who signed up 1–48 hours ago and hasn't connected anything: never tried, or their
 * latest try was abandoned or failed. Once per owner (the event's dedupe key); someone who only
 * joined a team is left out, and so is one HighLevel heard about 5 minutes into their sign-in
 * (alertUnfinishedConnects). Database writes only; Walter's workflow sends the email and SMS.
 * Returns how many were queued.
 */
export async function queueConnectNudges(
  db: ServiceClient,
  now: Date = new Date(),
): Promise<number> {
  const from = new Date(now.getTime() - NUDGE_LOOKBACK_MS).toISOString();
  const to = new Date(now.getTime() - NUDGE_AFTER_MS).toISOString();
  // Sign-ups, from their own signed_up event (queued once per new login, with its organization).
  const { data: signups, error } = await db
    .from("crm_events")
    .select("user_id, organization_id, created_at")
    .eq("event", "signed_up")
    .gte("created_at", from)
    .lte("created_at", to)
    .order("created_at")
    .limit(500);
  if (error) throw new Error(`connect nudge: reading sign-ups failed: ${error.message}`);
  const ids = (signups ?? []).map((s) => s.user_id).filter((id): id is string => !!id);
  if (!ids.length) return 0;
  // Nudged before, or already told 5 minutes into their sign-in (18 Dec): one message, not two.
  const [{ data: already }, { data: early }] = await Promise.all([
    db.from("crm_events").select("user_id").eq("event", "connect_nudge").in("user_id", ids),
    db
      .from("crm_events")
      .select("user_id")
      .eq("event", "connect_failed")
      .eq("details->>early", "true")
      .in("user_id", ids),
  ]);
  const done = new Set([...(already ?? []), ...(early ?? [])].map((r) => r.user_id));

  let queued = 0;
  for (const s of signups ?? []) {
    if (queued >= PER_RUN) break;
    if (!s.user_id || !s.organization_id || done.has(s.user_id)) continue;
    // The organizations this login owns: its own (personal) and any it created.
    const { data: orgs } = await db
      .from("organizations")
      .select("id")
      .or(`personal_of.eq.${s.user_id},created_by.eq.${s.user_id}`);
    const orgIds = (orgs ?? []).map((o) => o.id);
    const { data: tenants } = orgIds.length
      ? await db.from("tenants").select("id").in("organization_id", orgIds)
      : { data: [] as { id: string }[] };
    const tenantIds = (tenants ?? []).map((t) => t.id);
    // Came to join someone's team (accepted, or invited and not accepted yet) and has no business
    // of its own: not ours to nudge (review fix, 15 Dec).
    if (!tenantIds.length) {
      const [{ count: accepted }, { data: pending }] = await Promise.all([
        db
          .from("organization_invites")
          .select("id", { count: "exact", head: true })
          .eq("accepted_by", s.user_id),
        db.rpc("invites_for_user", { p_user: s.user_id }),
      ]);
      if (
        joinsATeam({
          ownsBusiness: false,
          acceptedInvites: accepted ?? 0,
          pendingInvites: Array.isArray(pending) ? pending.length : 0,
        })
      ) {
        continue;
      }
    }
    const { count: accounts } = tenantIds.length
      ? await db
          .from("social_accounts")
          .select("id", { count: "exact", head: true })
          .in("tenant_id", tenantIds)
      : { count: 0 };
    const { data: latest } = await db
      .from("connect_attempts")
      .select("outcome, started_at, platform")
      .eq("user_id", s.user_id)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const reason = nudgeReason({
      signedUpAt: new Date(s.created_at),
      now,
      latestTry: latest
        ? { outcome: latest.outcome, startedAt: new Date(latest.started_at) }
        : null,
      everConnected: (accounts ?? 0) > 0,
    });
    if (reason === null || reason === "wait") continue;
    await queueCrmEvent(db, {
      event: "connect_nudge",
      userId: s.user_id,
      orgId: s.organization_id,
      dedupeKey: "connect_nudge",
      details: { nudge_reason: reason, connect_platform: latest?.platform ?? "" },
    });
    queued += 1;
  }
  return queued;
}
