import Link from "next/link";
import { cn } from "cn";
import { getCurrentTenant } from "@/features/tenants";
import { isPlatformId, platformLabel } from "@/lib/social/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { ConnectedDance } from "./connected-dance";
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
          <Link href="/today" className={cn(QUIET, "no-underline")}>
            Skip for now
          </Link>
        </div>
      </div>
    );
  }
  const { count } = await getServiceClient()
    .from("social_accounts")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenant.id)
    .eq("platform", platform)
    .eq("status", "active");
  return <ConnectedDance label={label} connected={(count ?? 0) > 0} />;
}
