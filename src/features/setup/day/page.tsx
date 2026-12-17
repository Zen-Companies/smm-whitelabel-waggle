import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { PASTE_MAX, pastePrompt } from "@/features/ai-setup";
import { detectInApp } from "@/features/auth";
import { loadPlatformStatuses } from "@/features/platforms";
import { getCurrentTenant, getOpenOrg, openBrandOrgId } from "@/features/tenants";
import { can } from "@/features/orgs";
import { recordJourney } from "@/lib/journey";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { deviceOf } from "../connect-help";
import { isInAppBrowser } from "../first-connect";
import { InAppGate } from "../in-app-gate";
import { connectRows } from "../welcome-connect";
import { EMPTY_SNAPSHOT } from "./day";
import { loadSnapshot } from "./store";
import { DayView } from "./view";

/**
 * Your day with Waggle (approved 17 Dec) on /connect/try, from "Not ready to connect? See your day
 * with Waggle ›": the same things and the same day as last time. Only before any account is
 * connected (the card's rule): after that the day's post is waiting in setup.
 */
export async function DayPage() {
  const db = getServiceClient();
  const [user, org, brandOrg] = await Promise.all([
    getCurrentUser(),
    getOpenOrg(),
    openBrandOrgId(),
  ]);
  let tenantId: string | null = null;
  if (brandOrg) {
    const tenant = await getCurrentTenant();
    if (!can(tenant.role, "brand.settings")) redirect("/connect");
    tenantId = tenant.id;
    const { count } = await db
      .from("social_accounts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .eq("status", "active");
    if ((count ?? 0) > 0) redirect("/setup");
  }
  const [h, statuses, initial] = await Promise.all([
    headers(),
    loadPlatformStatuses(db),
    tenantId ? loadSnapshot(db, tenantId) : EMPTY_SNAPSHOT,
    recordJourney(db, {
      userId: user.id,
      organizationId: org?.id ?? null,
      tenantId,
      step: "day_opened",
      once: "day_opened",
    }),
  ]);
  const ua = h.get("user-agent");
  const inApp = isInAppBrowser(ua);
  // By the time a place is tapped the business has been made (Add makes it).
  const { main, more } = connectRows({ statuses, inApp, hasBrand: true });
  return (
    <DayView
      initial={initial}
      places={main}
      morePlaces={more}
      canTalk={!detectInApp(ua)}
      ai={{
        prompt: pastePrompt({ businessName: initial.name, questions: [] }),
        max: PASTE_MAX,
      }}
      gate={inApp ? <InAppGate app={inApp} device={deviceOf(ua)} /> : null}
    />
  );
}
