import "server-only";
import { connectableHere, notInApp } from "@/features/accounts";
import { freeAccountsFull } from "@/features/billing";
import { can } from "@/features/orgs";
import { loadPlatformStatuses } from "@/features/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { asksBusinessName } from "./card-first";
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
  const { places, more, soon, later } = connectPlaces(statuses);
  const marked = (list: typeof places) =>
    list.map((p) => ({ ...p, notInApp: notInApp(p.platform) }));
  const mayAdd = can(org.role, "brands.add");
  return {
    organizationName: org.name,
    hasBrand,
    /** Without a business yet, connecting makes it: only for those who can add one. */
    mayConnect: hasBrand || mayAdd,
    /** Shared with others, no business yet: ask its name (tenants.addBrand) before connecting. */
    nameFirst:
      mayAdd &&
      asksBusinessName({
        hasBrand,
        personal: org.personal,
        cardFirst: false,
        connectLater: false,
      }),
    /** `notInApp`: why this one can't be connected in the app, to say before a tap. */
    places: marked(places),
    suggested: connectableHere(places.map((p) => p.platform))[0] ?? null,
    more: marked(more),
    soon: marked(soon),
    later: marked(later),
    /** Free, with its accounts all in use. */
    full: free?.full ?? false,
    unfinished,
    problem: connectProblem(back, null),
  };
}
