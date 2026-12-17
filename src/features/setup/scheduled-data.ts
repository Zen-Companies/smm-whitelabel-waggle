import "server-only";
import { redirect } from "next/navigation";
import { loadBilling, loadPlans, orgOnPaidPlan } from "@/features/billing";
import { getTenantFor } from "@/features/tenants";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { destinationNames } from "./first-post";
import { loadConnected } from "./first-post-data";
import { addMediaWords, scheduleTargets, whenWords } from "./next-posts";
import { loadSavedPosts } from "./next-posts-data";
import { scheduleSavedPosts } from "./next-posts-schedule";

const onItsWay = (s: string | null) => s === "scheduled" || s === "queued" || s === "publishing";

/** "4 Jan" in the viewer's zone. */
function shortDay(iso: string, timeZone: string): string {
  const fmt = (tz: string) =>
    new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: tz });
  try {
    return fmt(timeZone);
  } catch {
    return fmt("UTC");
  }
}

/**
 * Schedules the saved posts when the plan is paid (claimed per post, so never twice), and says
 * which are scheduled. Null: not paid yet.
 */
export async function loadScheduled() {
  const tenant = await getTenantFor("posts.write");
  if (!tenant) redirect("/today");
  const db = getServiceClient();
  const paid = await orgOnPaidPlan(db, tenant.organizationId);
  if (!paid) return null;
  const run = await scheduleSavedPosts(
    { db, social: getSocialProvider },
    { tenantId: tenant.id, organizationId: tenant.organizationId, actor: tenant.userId },
  );
  const [posts, accounts, bill, plans, zone] = await Promise.all([
    loadSavedPosts(db, tenant.id),
    loadConnected(db, tenant.id),
    loadBilling(db, tenant.organizationId),
    loadPlans(db),
    viewerTimeZone(),
  ]);
  const scheduled = posts.filter((p) => p.claim === "schedule" && onItsWay(p.postStatus));
  const platforms = new Set(accounts.map((a) => a.platform));
  const planName =
    bill?.plan && bill.plan in plans ? plans[bill.plan as keyof typeof plans].name : "your plan";
  const trialEnd = bill?.status === "trialing" ? bill.trial_ends_at : null;
  // Onboarding fix 2: where words alone went (Facebook, LinkedIn…); Instagram-only or TikTok-only
  // owners add a photo or video to each and post them from What's waiting.
  const scheduledOn = destinationNames(scheduleTargets(accounts, false).map((a) => a.platform));
  const needsMedia = addMediaWords([...platforms]);
  return {
    failed: run.failed,
    posts: scheduled.map((p) => ({
      id: p.id,
      title: p.title,
      when: whenWords(p),
      whenShort: whenWords(p, false),
    })),
    planName,
    /** In the free month: when the first charge is. */
    trialEnds: trialEnd && shortDay(trialEnd, zone),
    scheduledOn,
    needsMedia,
    hasInstagram: platforms.has("instagram"),
  };
}
