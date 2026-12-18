import "server-only";
import { redirect } from "next/navigation";
import { PASTE_MAX, pastePrompt } from "@/features/ai-setup";
import { can } from "@/features/orgs";
import { getCurrentTenant, getOpenOrg, openBrandOrgId } from "@/features/tenants";
import { recordJourney } from "@/lib/journey";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { EMPTY_SNAPSHOT } from "./day";
import { loadSnapshot } from "./store";

/**
 * What Your day with Waggle opens with. Only before any account is connected (the card's rule):
 * after that the day's post is waiting in setup.
 */
export async function loadDayPage() {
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
  const [initial] = await Promise.all([
    tenantId ? loadSnapshot(db, tenantId) : EMPTY_SNAPSHOT,
    recordJourney(db, {
      userId: user.id,
      organizationId: org?.id ?? null,
      tenantId,
      step: "day_opened",
      once: "day_opened",
    }),
  ]);
  return {
    initial,
    /** What the owner's own AI is asked, and how long its answer may be. */
    ai: {
      prompt: pastePrompt({ businessName: initial.name, questions: [] }),
      max: PASTE_MAX,
    },
  };
}
