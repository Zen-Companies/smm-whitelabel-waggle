"use server";

import * as Sentry from "@sentry/nextjs";
import { redirect } from "next/navigation";
import { getTenantFor, openBrandOrgId } from "@/features/tenants";
import { orgOnFree } from "@/features/billing";
import {
  exitHome,
  exitLanding,
  isOnboardingExit,
  markOnboardingDone,
} from "@/lib/setup/onboarding";
import { getServiceClient } from "@/lib/supabase/service";

/**
 * Finish later and Go to my home (owner, 10 Dec): two of the 3 things that end onboarding (the
 * third is the first win). Marks the business through onboarding with how it ended (audited by
 * markOnboardingDone), then opens the home, or for an owner without a card onboarding's plan
 * screen first (P5, 11 Dec). Without a business yet (Connect), it only opens the home, which
 * sends them on as before.
 */
export async function leaveOnboarding(formData: FormData): Promise<void> {
  const how = formData.get("how");
  const to = formData.get("to");
  const offer = formData.get("offer") !== "0";
  let landing = exitHome(to);
  if (isOnboardingExit(how) && (await openBrandOrgId())) {
    const tenant = await getTenantFor("brand.settings");
    // The owner's onboarding: an admin's way out never ends it (staging QA, 10 Dec).
    if (tenant?.role === "owner") {
      const db = getServiceClient();
      await markOnboardingDone(db, {
        tenantId: tenant.id,
        how,
        userId: tenant.userId,
      }).catch((e: unknown) =>
        Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "onboarding_exit" } }),
      );
      // Onboarding P5 (owner, 11 Dec): without a card, onboarding's plan screen first; with one,
      // straight home. Unknown (a failed lookup) counts as having one: never a sell by mistake.
      const noCard = await orgOnFree(db, tenant.organizationId).catch(() => false);
      landing = exitLanding({ noCard, offer, to });
    }
  }
  redirect(landing);
}
