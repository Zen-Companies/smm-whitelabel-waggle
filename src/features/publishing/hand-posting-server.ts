import "server-only";
import { orgOnFree } from "@/features/billing";
import { isStaffAdmin } from "@/features/staff";
import type { ServiceClient } from "@/lib/supabase/service";

/**
 * Combined onboarding, part 4 (decision 6): the composer is "post now, 1 account" for a Free
 * organization. Always on, switch or not: Free never schedules or posts to several accounts, so a
 * direct call to the composer's actions is refused too (the audit's known gap, 4 Dec).
 * Waggle's admins keep the full composer for their own organization's plan (hotfix 4 Dec, #156).
 */
export async function postsHandOnly(db: ServiceClient, orgId: string): Promise<boolean> {
  if (await isStaffAdmin().catch(() => false)) return false;
  return orgOnFree(db, orgId).catch(() => false);
}
