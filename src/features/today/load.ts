import "server-only";
import { loadTodayActivity } from "@/features/approvals";
import { loadCatchUpView } from "@/features/catch-up";
import { can } from "@/features/orgs";
import { loadPriceTip } from "@/features/setup";
import { getCurrentTenant } from "@/features/tenants";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { createServerSupabase, getCurrentUser } from "@/lib/supabase/server";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { loadToday } from "./data";
import { todayIsWalter, todayLayout, todayNeedsActivity } from "./layout";

/**
 * Everything Today shows for the open brand, laid out (todayLayout). The website's Today and the
 * phone app's both start here.
 */
export async function loadTodayPage() {
  const tenant = await getCurrentTenant();
  const [supabase, user] = await Promise.all([createServerSupabase(), getCurrentUser()]);
  const now = new Date();
  const data = await loadToday(supabase, tenant.id, now);
  const activity = todayNeedsActivity(data)
    ? await loadTodayActivity(supabase, tenant.id, new Date(), 5, await viewerTimeZone())
    : [];
  const quietPath = quietPathEnabled();
  const walter = todayIsWalter(data, quietPath);
  const [postsThisWeek, priceTip] = walter
    ? await Promise.all([
        countPostsThisWeek(supabase, tenant.id, now),
        loadPriceTip(tenant.id, now),
      ])
    : [0, null];
  const layout = todayLayout({
    data,
    now,
    fullName: user.user_metadata?.full_name,
    quietPath,
    activity: activity.length,
    postsThisWeek,
    priceTip,
  });
  // First connect's catch-up (19/20 Nov), loaded once.
  const catchUp = data.accounts.length === 0 ? null : await loadCatchUpView();
  return {
    tenant,
    data,
    activity,
    layout,
    catchUp,
    /** Viewers see the replies but can't send them. */
    canSend: can(tenant.role, "replies.approve"),
  };
}

/** Posts this week for Walter's tile: out in the last 7 days, or scheduled for the next 7. */
async function countPostsThisWeek(
  db: Awaited<ReturnType<typeof createServerSupabase>>,
  tenantId: string,
  now: Date,
): Promise<number> {
  const week = 7 * 86_400_000;
  const [out, ahead] = await Promise.all([
    db
      .from("posts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .gte("published_at", new Date(now.getTime() - week).toISOString()),
    db
      .from("posts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .is("published_at", null)
      .gte("scheduled_for", now.toISOString())
      .lte("scheduled_for", new Date(now.getTime() + week).toISOString()),
  ]);
  return (out.count ?? 0) + (ahead.count ?? 0);
}
