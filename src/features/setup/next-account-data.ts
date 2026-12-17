import "server-only";
import { connectableHere } from "@/features/accounts";
import {
  accountAllowance,
  activeAccountsInOrg,
  chargeDay,
  firstChargeAt,
  loadBilling,
  loadOrgPlan,
  TRIAL,
} from "@/features/billing";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { connectHint } from "@/lib/social/connect-hints";
import { isPlatformId, platformLabel } from "@/lib/social/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { nextPlatform } from "./dms-path";
import { loadMorePlaces } from "./missed-data";

/** Used where a platform has no connect hint (connect-hints.ts says what's needed first). */
const SUBLINE: Record<string, string> = {
  instagram: "Business or creator account",
  facebook: "Your Facebook Page",
  googlebusiness: "Reviews",
  tiktok: "Business account comments",
  youtube: "Comments on your videos",
  linkedin: "Your company page",
};

/** What Connect your next account shows. `connect`: the platform picked before, suggested first. */
export async function loadNextAccount(connect: string | null) {
  const tenant = await getCurrentTenant();
  const db = getServiceClient();
  const now = new Date();
  const [places, plan, bill, inUse, zone] = await Promise.all([
    loadMorePlaces(db, tenant.id),
    loadOrgPlan(db, tenant.organizationId, now),
    loadBilling(db, tenant.organizationId),
    activeAccountsInOrg(db, tenant.organizationId),
    viewerTimeZone(),
  ]);
  const available = places.more.map((m) => m.platform);
  const here = connectableHere(available);
  const suggested =
    connect && isPlatformId(connect) && here.includes(connect)
      ? connect
      : nextPlatform(places.connected, here);
  const rows = [
    ...(suggested ? [suggested] : []),
    ...available.filter((p) => p !== suggested),
  ].slice(0, 3);
  const paid = !!plan && plan.plan !== "free";
  const planName = paid ? plan.details.name : "Solo";
  const room = paid ? accountAllowance(plan.details, plan.extraAccounts) - inUse : 0;
  // The webhook may land after the return: the first charge from the free month's length.
  const firstCharge = chargeDay(
    bill?.trial_ends_at ?? firstChargeAt({ start: now, freeDays: TRIAL.days }),
    zone,
  );
  return {
    businessName: tenant.name,
    suggested,
    places: rows.map((platform) => ({
      platform,
      label: platformLabel(platform),
      needs: connectHint(platform)?.needs ?? SUBLINE[platform] ?? null,
    })),
    paid,
    planName,
    freeMonth: paid && plan.freeMonth,
    room,
    firstCharge,
    connected: places.connected
      ? { platform: places.connected, label: platformLabel(places.connected) }
      : null,
    canConnect: can(tenant.role, "brand.settings"),
  };
}
