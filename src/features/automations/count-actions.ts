"use server";

import { getCurrentTenant } from "@/features/tenants";
import { loadAutomationsOn } from "./count-data";

/**
 * The avatar menu's "Automations · 5 on" (phones, board "RAutomationsPage", 11 Dec): read only
 * when the menu opens, so the pages never wait on Zernio for it. Any member of the brand may see
 * the count; null when it can't be read.
 */
export async function automationsOnAction(): Promise<number | null> {
  const tenant = await getCurrentTenant();
  return loadAutomationsOn(tenant.id, tenant.zernioProfileId);
}
