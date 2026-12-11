import Link from "next/link";
import * as Sentry from "@sentry/nextjs";
import { cn } from "cn";
import { reconcileConnectedAccounts } from "@/features/accounts";
import { getSocialProvider } from "@/lib/social";
import { getCurrentTenant } from "@/features/tenants";
import { isPlatformId, platformLabel } from "@/lib/social/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { ConnectedDance } from "./connected-dance";
import { ExitLink } from "./exit-link";
import { PRIMARY, QUIET } from "./setup-frame";

// Combined onboarding, part 2 (approved 5 Dec): /setup/connected, where 9b's Connect comes back
// (?connecting=<platform>). The waggle dance while the account arrives (Walter's 10), then Today.
// A sign-in that didn't connect says so in place, with Try again.

export async function ConnectedView({
  connecting,
  failed,
}: {
  connecting: string | null;
  failed: boolean;
}) {
  const tenant = await getCurrentTenant();
  const platform = connecting && isPlatformId(connecting) ? connecting : null;
  const label = platform ? platformLabel(platform) : "your account";
  if (failed || !platform) {
    return (
      <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center gap-4 py-10">
        <h1 className="font-display text-[24px] leading-tight font-semibold">
          {platform ? `${label} didn’t connect` : "Nothing was connected"}
        </h1>
        <p className="text-ink-2 text-[14.5px]">
          Nothing changed. Try again, or connect it later from Settings.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/setup/next-account${platform ? `?connect=${platform}` : ""}`}
            className={cn(PRIMARY, "no-underline")}
          >
            Try again
          </Link>
          <ExitLink how="go_home" to="/today" className={cn(QUIET, "no-underline")}>
            Skip for now
          </ExitLink>
        </div>
      </div>
    );
  }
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
  return <ConnectedDance label={label} connected={connected} />;
}
