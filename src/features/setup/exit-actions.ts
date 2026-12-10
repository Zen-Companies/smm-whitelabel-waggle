"use server";

import * as Sentry from "@sentry/nextjs";
import { redirect } from "next/navigation";
import { getTenantFor, openBrandOrgId } from "@/features/tenants";
import { exitHome, isOnboardingExit, markOnboardingDone } from "@/lib/setup/onboarding";
import { getServiceClient } from "@/lib/supabase/service";

/**
 * Finish later and Go to my home (owner, 10 Dec): two of the 3 things that end onboarding (the
 * third is the first win). Marks the business through onboarding with how it ended (audited by
 * markOnboardingDone), then opens the home. Without a business yet (Connect), it only opens the
 * home, which sends them on as before.
 */
export async function leaveOnboarding(formData: FormData): Promise<void> {
  const how = formData.get("how");
  const to = exitHome(formData.get("to"));
  if (isOnboardingExit(how) && (await openBrandOrgId())) {
    const tenant = await getTenantFor("brand.settings");
    // The owner's onboarding: an admin's way out never ends it (staging QA, 10 Dec).
    if (tenant?.role === "owner") {
      await markOnboardingDone(getServiceClient(), {
        tenantId: tenant.id,
        how,
        userId: tenant.userId,
      }).catch((e: unknown) =>
        Sentry.captureException(e, { extra: { tenantId: tenant.id, step: "onboarding_exit" } }),
      );
    }
  }
  redirect(to);
}
