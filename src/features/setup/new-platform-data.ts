import "server-only";
import { loadCatchUpProgress } from "@/features/catch-up";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { recordJourney } from "@/lib/journey";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { loadAnswerQueue, waitingGroups, type WaitingGroup } from "./answer-queue";

/** Each look's first view, per platform (Staff → Customers' timeline); never stops the page. */
function seen(
  db: ServiceClient,
  tenant: { id: string; userId: string; organizationId: string },
  platform: string,
  look: "connecting" | "reading" | "missed" | "failed",
  waiting?: number,
): Promise<void> {
  return recordJourney(db, {
    userId: tenant.userId,
    organizationId: tenant.organizationId,
    tenantId: tenant.id,
    step: "new_platform_viewed",
    details: { platform, look, ...(waiting === undefined ? {} : { waiting }) },
    once: `new_platform:${tenant.id}:${platform}:${look}`,
  });
}

/** A platform connected moments ago whose read hasn't started yet. */
const READ_STARTS_MS = 2 * 60_000;

export type NewPlatform =
  | { look: "connecting" }
  | { look: "failed" }
  /** `found`: so far; null before the read has started. */
  | { look: "reading"; found: { comments: number; messages: number } | null }
  | { look: "missed"; waiting: number; groups: WaitingGroup[]; mayAnswer: boolean };

/**
 * A platform connected after the first one: connecting, its last 30 days being read, then what's
 * waiting there. `failed`: the sign-in came back with an error.
 */
export async function loadNewPlatform(platform: string, failed: boolean): Promise<NewPlatform> {
  const tenant = await getCurrentTenant();
  const db = getServiceClient();
  const now = new Date();
  const { data: account } = await db
    .from("social_accounts")
    .select("id, created_at")
    .eq("tenant_id", tenant.id)
    .eq("platform", platform)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!account) {
    // Back from the sign-in: the account is on its way, unless it failed.
    const look = failed ? "failed" : "connecting";
    await seen(db, tenant, platform, look);
    return { look };
  }

  const progress = await loadCatchUpProgress(db, tenant.id, now);
  const own = progress && progress.platform === platform ? progress : null;
  const fresh = now.getTime() - Date.parse(account.created_at) < READ_STARTS_MS;
  // Reading the last 30 days (the first platform's reading screen, here for this one).
  if ((own && own.phase !== "ready") || (!own && fresh)) {
    await seen(db, tenant, platform, "reading");
    return {
      look: "reading",
      found: own && { comments: own.commentsFound, messages: own.messagesFound },
    };
  }

  const queue = await loadAnswerQueue(db, tenant.id, now, platform);
  await seen(db, tenant, platform, "missed", queue.length);
  return {
    look: "missed",
    waiting: queue.length,
    groups: waitingGroups(queue, now),
    mayAnswer: can(tenant.role, "replies.approve"),
  };
}
