import "server-only";
import { redirect } from "next/navigation";
import { UNDO_WINDOW_MS } from "@/features/approvals";
import { orgOnFree } from "@/features/billing";
import { can } from "@/features/orgs";
import { loadPlatformStatuses, statusOf } from "@/features/platforms";
import { getCurrentTenant } from "@/features/tenants";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { CONNECTABLE, platformLabel } from "@/lib/social/platforms";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { loadAnswerQueue, loadReturnFacts, returnLook } from "./answer-queue";
import { firstNameOf } from "./copy";
import type { MoreChip } from "./more-accounts";
import { loadWaitingPosts } from "./next-posts-data";
import { loadWhatIKnow } from "./what-i-know";

// What "What's waiting" (/catch-up) and its chat (/catch-up/reply) show.

const MORE_FIRST = ["tiktok", "facebook", "instagram", "googlebusiness"] as const;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** The places not connected yet, in the pitch's order. */
export async function loadMorePlaces(
  db: ServiceClient,
  tenantId: string,
): Promise<{ connected: string | null; using: number; more: MoreChip[] }> {
  const [{ data: accounts }, statuses] = await Promise.all([
    db
      .from("social_accounts")
      .select("platform, created_at")
      .eq("tenant_id", tenantId)
      .order("created_at"),
    loadPlatformStatuses(db),
  ]);
  const have = new Set((accounts ?? []).map((a) => a.platform));
  const places = [
    ...MORE_FIRST,
    ...CONNECTABLE.filter((p) => !(MORE_FIRST as readonly string[]).includes(p)),
  ];
  return {
    connected: accounts?.[0]?.platform ?? null,
    using: have.size,
    more: places
      .filter((p) => !have.has(p) && statusOf(statuses, p) === "available")
      .map((p) => ({ platform: p, label: platformLabel(p) })),
  };
}

/**
 * Coming back to what's waiting: what came in, was lost and closes soon since `lastVisit` (ms; the
 * viewer's own note of it, NaN or 0: a week).
 */
export async function loadMissedReturn(lastVisit: number) {
  const tenant = await getCurrentTenant();
  const db = getServiceClient();
  const now = new Date();
  const [user, onFree] = await Promise.all([
    getCurrentUser(),
    orgOnFree(db, tenant.organizationId),
  ]);
  const isOwner = can(tenant.role, "billing.view");
  const since =
    Number.isFinite(lastVisit) && lastVisit > 0 && lastVisit < now.getTime()
      ? new Date(lastVisit)
      : new Date(now.getTime() - WEEK_MS);
  const [facts, places, posts] = await Promise.all([
    loadReturnFacts(db, tenant.id, since, now),
    loadMorePlaces(db, tenant.id),
    // Quiet accounts (6b, Option A, 4 Dec): no-card owners with saved posts see them first.
    quietPathEnabled() && onFree ? loadWaitingPosts(db, tenant) : Promise.resolve(null),
  ]);
  // Nothing connected yet: Connect first.
  if (!places.connected) redirect("/connect");
  // Combined onboarding, part 4 (decision 2, approved 5 Dec): with the switch on, a Free owner's
  // home is Today in the app (Walter's Free home, part 3's Q1a/Q7b on the engagement pick), so
  // What's waiting hands over to it.
  if (quietPathEnabled() && onFree && isOwner) redirect("/today");
  return {
    look: returnLook(facts, since, now),
    since,
    now,
    facts,
    posts,
    onFree,
    firstName: firstNameOf(user.user_metadata?.full_name, user.email),
    platform: platformLabel(places.connected),
    more: isOwner && onFree ? places.more : [],
  };
}

/**
 * The chat that answers what's waiting, or null for someone who can't answer. `only`: this
 * platform's messages (a platform just connected after the card, 2 Dec).
 */
export async function loadMissedAnswer(only: string | null) {
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, "replies.approve")) return null;
  const db = getServiceClient();
  const now = new Date();
  const [queue, places, onFree, know, sentBefore] = await Promise.all([
    loadAnswerQueue(db, tenant.id, now, only),
    loadMorePlaces(db, tenant.id),
    orgOnFree(db, tenant.organizationId),
    loadWhatIKnow(db, tenant.id),
    // Every reply this business ever sent (the Done checklist's "N replies sent", QA 2 Dec).
    db
      .from("drafts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .eq("status", "sent")
      .then((r) => r.count ?? 0),
  ]);
  const free = onFree && can(tenant.role, "billing.view");
  return {
    now,
    queue,
    platform: only ?? places.connected ?? "instagram",
    platformName: only
      ? platformLabel(only)
      : places.connected
        ? platformLabel(places.connected)
        : "your account",
    more: free ? places.more : [],
    undoMs: UNDO_WINDOW_MS,
    business: know.business,
    facts: know.facts,
    sentBefore,
    onFree: free,
  };
}
