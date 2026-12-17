import "server-only";
import { redirect } from "next/navigation";
import { connectableHere } from "@/features/accounts";
import { UNDO_WINDOW_MS } from "@/features/approvals";
import { loadReplyLimit, orgOnFree, planLimitsOn } from "@/features/billing";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { loadTenantAiSpend } from "@/lib/llm/spend";
import { platformLabel } from "@/lib/social/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { loadAnswerQueue } from "./answer-queue";
import type { DmsAnswerProps, KnownFact } from "./dms-answer";
import { limitLine, nextPlatform } from "./dms-path";
import { firstPostIsLive } from "./first-post-data";
import { loadMorePlaces } from "./missed-data";
import { loadWhatIKnow } from "./what-i-know";

function day(d: Date): string {
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
}

/**
 * What /setup/answer shows, or null for someone who can't answer. What's waiting comes live from
 * the Inbox (DMs past their 24 hours are left out: they can't be sent, so they're never drafted
 * here either).
 */
export async function loadDmsAnswer(
  from: "dms" | "engagement",
): Promise<Required<DmsAnswerProps> | null> {
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, "replies.approve")) return null;
  const db = getServiceClient();
  const now = new Date();
  const [queue, places, onFree, know, limitsOn, spend] = await Promise.all([
    loadAnswerQueue(db, tenant.id, now),
    loadMorePlaces(db, tenant.id),
    orgOnFree(db, tenant.organizationId),
    loadWhatIKnow(db, tenant.id),
    planLimitsOn(db),
    loadTenantAiSpend(db, tenant.id, now).catch(() => null),
  ]);
  // Lane 3's B3 ticks "Your first post is live" only when it is.
  const firstPostLive = from === "engagement" ? await firstPostIsLive(db, tenant.id) : false;
  if (!places.connected) redirect("/connect");
  const limit = limitsOn ? await loadReplyLimit(db, tenant.organizationId, now) : null;
  const facts: KnownFact[] = know.facts.map((f) => ({
    field: f.field,
    entryId: f.entryId,
    value: f.value,
  }));
  const available = connectableHere(places.more.map((m) => m.platform));
  const next = nextPlatform(places.connected, available);
  return {
    queue,
    platform: platformLabel(places.connected),
    onFree,
    undoMs: UNDO_WINDOW_MS,
    facts,
    limitNote: limitLine({
      replies: limit
        ? {
            level: limit.limit.level,
            used: limit.limit.used,
            allowance: limit.limit.allowance,
            resets: day(limit.limit.resetsAt),
          }
        : null,
      aiCapReached: spend?.level === "reached",
    }),
    next: next ? { platform: next, label: platformLabel(next) } : null,
    others: places.more.filter((m) => m.platform !== next),
    from,
    firstPostLive,
  };
}
