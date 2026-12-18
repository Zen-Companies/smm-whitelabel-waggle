import "server-only";
import { redirect } from "next/navigation";
import {
  loadUnfinishedConnect,
  reconcileOpenConnect,
  type UnfinishedConnect,
} from "@/features/accounts";
import { can } from "@/features/orgs";
import { getCurrentTenant, getOpenOrg } from "@/features/tenants";
import { createServerSupabase } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";

/** The organization Connect is for, and whether it has a business yet. */
export async function loadConnectOrg() {
  const org = await getOpenOrg();
  if (!org) redirect("/login");
  const supabase = await createServerSupabase();
  const { count } = await supabase
    .from("tenants")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", org.id);
  return { org, hasBrand: (count ?? 0) > 0 };
}

/**
 * Setup step 1 (Walter's flow, 20 Nov): Connect. A business that already has an account goes
 * on to setup (or Today once setup is finished); one that can't connect goes to Today. Returns
 * "Didn't finish?" (26 Nov): a connect that left for the sign-in and never came back.
 */
export async function loadConnectTry(): Promise<UnfinishedConnect | null> {
  const db = getServiceClient();
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, "accounts.manage")) redirect("/today");
  // Finished somewhere else (9 Dec): a try still open may have finished in the platform's app,
  // another browser or on a computer; ask Zernio first so it shows as connected, not a retry.
  await reconcileOpenConnect(tenant.id);
  const [{ data: accounts }, { data: t }] = await Promise.all([
    db.from("social_accounts").select("platform, status").eq("tenant_id", tenant.id),
    db.from("tenants").select("setup_done_at").eq("id", tenant.id).single(),
  ]);
  if (accounts?.some((a) => a.status === "active"))
    redirect(t?.setup_done_at ? "/today" : "/setup");
  return loadUnfinishedConnect(await createServerSupabase(), tenant.id, []);
}
