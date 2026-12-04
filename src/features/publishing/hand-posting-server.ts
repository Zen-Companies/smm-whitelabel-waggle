import "server-only";
import { orgOnFree } from "@/features/billing";
import { isStaffAdmin } from "@/features/staff";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import type { ServiceClient } from "@/lib/supabase/service";

/**
 * Combined onboarding, part 4 (decision 6): the composer is "post now, 1 account" for a Free
 * organization, behind QUIET_PATH_ENABLED (with it off, Free owners have no dashboard, as today).
 * Waggle's admins keep the full composer for their own organization's plan (hotfix 4 Dec, #156).
 */
export async function postsHandOnly(db: ServiceClient, orgId: string): Promise<boolean> {
  if (!quietPathEnabled()) return false;
  if (await isStaffAdmin().catch(() => false)) return false;
  return orgOnFree(db, orgId).catch(() => false);
}
