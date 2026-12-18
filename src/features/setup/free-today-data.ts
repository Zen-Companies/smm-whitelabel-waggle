import "server-only";
import { redirect } from "next/navigation";
import { orgOnFree } from "@/features/billing";
import { can, type OrgRole } from "@/features/orgs";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { platformLabel } from "@/lib/social/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { loadAnswerQueue, type QueueItem } from "./answer-queue";
import { nextPlatform } from "./dms-path";
import { loadEngagementHome } from "./free-home";
import { loadMorePlaces } from "./missed-data";

// Combined onboarding, part 4 (decision 2, approved 5 Dec; QUIET_PATH_ENABLED): a Free owner's
// Today is Walter's Free home. What it shows, read once for the website's page and the phone app.

/** A Free owner (who manages the bill) with the switch on: Today is Walter's Free home. */
export async function showsFreeToday(tenant: {
  role: OrgRole;
  organizationId: string;
}): Promise<boolean> {
  if (!quietPathEnabled()) return false;
  if (!can(tenant.role, "billing.view")) return false;
  return orgOnFree(getServiceClient(), tenant.organizationId).catch(() => false);
}

/** The Free home's messages and accounts. Nothing connected yet: Connect first. */
export async function loadFreeToday(
  tenant: { id: string; organizationId: string; name: string | null },
  now: Date,
) {
  const db = getServiceClient();
  const [{ data: t }, places, queue] = await Promise.all([
    db.from("tenants").select("start_path").eq("id", tenant.id).single(),
    loadMorePlaces(db, tenant.id),
    loadAnswerQueue(db, tenant.id, now).catch(() => [] as QueueItem[]),
  ]);
  // Nothing connected yet: Connect first (as What's waiting did).
  if (!places.connected) redirect("/connect");
  // The engagement pick: part 3's Free home (Q1a before the first post, Q7b after it).
  if (t?.start_path === "engagement") {
    return { kind: "engagement" as const, home: await loadEngagementHome(db, tenant) };
  }
  return {
    kind: "answer" as const,
    connected: places.connected,
    platformName: platformLabel(places.connected),
    /** Accounts in use. */
    using: places.using,
    next: nextPlatform(
      places.connected,
      places.more.map((m) => m.platform),
    ),
    queue,
    ready: queue.filter((q) => !!q.draft),
  };
}
