import "server-only";
import { freeAccountsFull } from "@/features/billing";
import { can } from "@/features/orgs";
import { loadPlatformStatuses } from "@/features/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { loadConnectOrg, loadConnectTry } from "./connect-data";
import { connectProblem } from "./first-connect";
import { connectPlaces } from "./welcome-connect";

/**
 * Connect as plain data, for the phone app: the same places, in the same order, with the page's
 * checks. `back`: what the sign-in came back with, said as the page says it.
 */
export async function loadConnectScreen(back: { platform?: string; error?: string }) {
  const { org, hasBrand } = await loadConnectOrg();
  const unfinished = hasBrand ? await loadConnectTry() : null;
  const db = getServiceClient();
  const [statuses, free] = await Promise.all([
    loadPlatformStatuses(db),
    freeAccountsFull(db, org.id),
  ]);
  return {
    organizationName: org.name,
    hasBrand,
    /** Without a business yet, connecting makes it: only for those who can add one. */
    mayConnect: hasBrand || can(org.role, "brands.add"),
    ...connectPlaces(statuses),
    /** Free, with its accounts all in use. */
    full: free?.full ?? false,
    unfinished,
    problem: connectProblem(back, null),
  };
}
