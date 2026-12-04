import Link from "next/link";
import { redirect } from "next/navigation";
import { UNDO_WINDOW_MS } from "@/features/approvals";
import { loadReplyLimit, orgOnFree, planLimitsOn } from "@/features/billing";
import { loadCatchUpProgress } from "@/features/catch-up";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { loadTenantAiSpend } from "@/lib/llm/spend";
import { platformLabel } from "@/lib/social/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { loadAnswerQueue } from "./answer-queue";
import { DmsAnswer, type KnownFact } from "./dms-answer";
import { limitLine, nextPlatform, postsLine, teachLine } from "./dms-path";
import { loadMorePlaces } from "./missed-view";
import { loadWhatIKnow } from "./what-i-know";
import { firstPostIsLive } from "./first-post-data";

// Combined onboarding, part 2 (approved 5 Dec): /setup/answer, Walter's 6 → 7 on the DMs path.
// What's waiting comes live from the Inbox (DMs past their 24 hours are left out: they can't be
// sent, so they're never drafted here either).

function day(d: Date): string {
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
}

export async function DmsAnswerView({
  from = "dms",
}: {
  /** Part 3: "engagement" is lane 3's B1–B3 (Q1's Start with the N waiting, Q4's Answer it). */
  from?: "dms" | "engagement";
} = {}) {
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, "replies.approve")) {
    return (
      <p className="text-ink-2">
        An owner or admin answers these. <Link href="/today">Go to Today</Link>
      </p>
    );
  }
  const db = getServiceClient();
  const now = new Date();
  const [queue, places, onFree, know, progress, limitsOn, spend] = await Promise.all([
    loadAnswerQueue(db, tenant.id, now),
    loadMorePlaces(db, tenant.id),
    orgOnFree(db, tenant.organizationId),
    loadWhatIKnow(db, tenant.id),
    loadCatchUpProgress(db, tenant.id, now),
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
  const available = places.more.map((m) => m.platform);
  const next = nextPlatform(places.connected, available);
  return (
    <DmsAnswer
      queue={queue}
      platform={platformLabel(places.connected)}
      onFree={onFree}
      undoMs={UNDO_WINDOW_MS}
      facts={facts}
      limitNote={limitLine({
        replies: limit
          ? {
              level: limit.limit.level,
              used: limit.limit.used,
              allowance: limit.limit.allowance,
              resets: day(limit.limit.resetsAt),
            }
          : null,
        aiCapReached: spend?.level === "reached",
      })}
      postsLine={postsLine(progress?.postsFound ?? null)}
      teachLine={teachLine(queue.map((q) => q.text))}
      next={next ? { platform: next, label: platformLabel(next) } : null}
      others={places.more.filter((m) => m.platform !== next)}
      from={from}
      firstPostLive={firstPostLive}
    />
  );
}
