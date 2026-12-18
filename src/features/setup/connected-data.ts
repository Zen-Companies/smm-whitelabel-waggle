import "server-only";
import * as Sentry from "@sentry/nextjs";
import { reconcileConnectedAccounts } from "@/features/accounts";
import { getCurrentTenant } from "@/features/tenants";
import { getSocialProvider } from "@/lib/social";
import { getServiceClient } from "@/lib/supabase/service";

/** Whether the open business has this platform now: it arrives moments after the sign-in. */
export async function loadArrived(platform: string): Promise<boolean> {
  const tenant = await getCurrentTenant();
  const db = getServiceClient();
  const isIn = async () => {
    const { count } = await db
      .from("social_accounts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .eq("platform", platform)
      .eq("status", "active");
    return (count ?? 0) > 0;
  };
  let connected = await isIn();
  // 7 Dec: like the first connect's screen, while it waits it also asks Zernio (through
  // SocialProvider) in case the account.connected webhook got lost. At most once every 15 s per
  // brand, however often the page looks again (reconcileConnectedAccounts holds that in the DB).
  if (!connected) {
    try {
      if (await reconcileConnectedAccounts({ db, social: getSocialProvider }, tenant.id)) {
        connected = await isIn();
      }
    } catch (e) {
      Sentry.captureException(e, { extra: { tenantId: tenant.id } });
    }
  }
  return connected;
}
