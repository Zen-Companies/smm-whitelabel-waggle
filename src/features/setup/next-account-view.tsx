import { Check } from "lucide-react";
import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
import { connectAccount } from "@/features/accounts";
import {
  accountAllowance,
  activeAccountsInOrg,
  chargeDay,
  firstChargeAt,
  loadBilling,
  loadOrgPlan,
  TRIAL,
} from "@/features/billing";
import { InAppGuard } from "@/features/auth";
import { can } from "@/features/orgs";
import { getCurrentTenant, recordInAppSwitch } from "@/features/tenants";
import { isPlatformId, platformLabel } from "@/lib/social/platforms";
import { connectHint } from "@/lib/social/connect-hints";
import { getServiceClient } from "@/lib/supabase/service";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { nextPlatform, roomLine } from "./dms-path";
import { ExitLink } from "./exit-link";
import { loadMorePlaces } from "./missed-view";
import { PRIMARY, QUIET } from "./setup-frame";

// Combined onboarding, part 2 (approved 5 Dec): Walter's 9b, where the free month's checkout from
// the DMs path returns (the card check first, as for every free month). "Your free month has
// started", then Connect your next account: the platform picked before paying (?connect=) is the
// suggested one; each Connect opens the platform's sign-in and comes back to the waggle dance (10).

/** Where each Connect comes back to: Walter's 10, the waggle dance, then Today. */
export const CONNECTED_PATH = "/setup/connected";

/** Used where a platform has no connect hint (connect-hints.ts says what's needed first). */
const SUBLINE: Record<string, string> = {
  instagram: "Business or creator account",
  facebook: "Your Facebook Page",
  googlebusiness: "Reviews",
  tiktok: "Business account comments",
  youtube: "Comments on your videos",
  linkedin: "Your company page",
};

function ConnectForm({
  platform,
  className,
  children,
}: {
  platform: string;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <form action={connectAccount}>
      <input type="hidden" name="platform" value={platform} />
      <input type="hidden" name="back" value={CONNECTED_PATH} />
      <button type="submit" className={className}>
        {children}
      </button>
    </form>
  );
}

export async function NextAccountView({
  connect,
  fromCheckout,
  posts = null,
}: {
  connect: string | null;
  fromCheckout: boolean;
  /**
   * Lane 3's Q9 (part 3): "Your 3 posts are scheduled" under the green band; the words then say
   * each account gets the same posts.
   */
  posts?: React.ReactNode;
}) {
  const tenant = await getCurrentTenant();
  const db = getServiceClient();
  const now = new Date();
  const [places, plan, bill, inUse, zone] = await Promise.all([
    loadMorePlaces(db, tenant.id),
    loadOrgPlan(db, tenant.organizationId, now),
    loadBilling(db, tenant.organizationId),
    activeAccountsInOrg(db, tenant.organizationId),
    viewerTimeZone(),
  ]);
  const available = places.more.map((m) => m.platform);
  const suggested =
    connect && isPlatformId(connect) && available.includes(connect)
      ? connect
      : nextPlatform(places.connected, available);
  const rows = [
    ...(suggested ? [suggested] : []),
    ...available.filter((p) => p !== suggested),
  ].slice(0, 3);
  const paid = !!plan && plan.plan !== "free";
  const planName = paid ? plan.details.name : "Solo";
  const room = paid ? accountAllowance(plan.details, plan.extraAccounts) - inUse : 0;
  // The webhook may land after the return: the first charge from the free month's length.
  const firstCharge = chargeDay(
    bill?.trial_ends_at ?? firstChargeAt({ start: now, freeDays: TRIAL.days }),
    zone,
  );
  const connected = places.connected ? platformLabel(places.connected) : null;
  const canConnect = can(tenant.role, "brand.settings");
  return (
    <div className="mx-auto flex w-full max-w-[520px] flex-1 flex-col gap-4">
      {paid && (
        <span className="bg-honey-tint text-honey-text self-end rounded-full px-3 py-1 text-[12.5px] font-bold">
          {planName}
          {plan.freeMonth ? " · free month" : ""}
        </span>
      )}
      {(fromCheckout || paid) && (
        <div
          role="status"
          className="border-success/30 bg-success-soft flex items-start gap-3 rounded-2xl border p-4"
        >
          <span className="bg-success text-surface inline-flex size-7 shrink-0 items-center justify-center rounded-full">
            <Check className="size-4" strokeWidth={3} aria-hidden />
          </span>
          <span className="flex flex-col gap-0.5">
            <b className="text-success text-[15px] font-semibold">Your free month has started</b>
            <span className="text-ink-2 text-[13.5px]">
              First charge {firstCharge}. We email you 3 days before.
            </span>
          </span>
        </div>
      )}
      {posts}
      <div className="flex flex-col gap-1">
        <h1
          className={cn(
            "font-display leading-tight font-semibold",
            posts ? "text-[21px]" : "text-[26px]",
          )}
        >
          Connect your next account
        </h1>
        <p className="text-ink-2 text-[14.5px]">
          {paid ? `${roomLine(planName, room)} ` : ""}
          {posts ? (
            "Each one you add gets the same posts, written once."
          ) : (
            <>
              Waggle reads each one&apos;s last 30 days
              {connected ? `, like it did for ${connected}` : ""}.
            </>
          )}
        </p>
      </div>
      {/* Any app's browser (phone rescue, 9 Dec): the same warning as setup's first Connect and
          Settings, before a Connect that would fail inside it. */}
      {canConnect && <InAppGuard where="connect" record={recordInAppSwitch} />}
      {canConnect && rows.length > 0 && (
        <ul className="flex flex-col gap-2.5">
          {rows.map((p) => {
            const on = p === suggested;
            return (
              <li
                key={p}
                className={cn(
                  "bg-surface flex items-center gap-3 rounded-2xl border px-3.5 py-3",
                  on ? "border-honey border-[1.5px]" : "border-line",
                )}
              >
                <PlatformMark platform={p} size={32} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <b className="text-[15px] font-semibold">{platformLabel(p)}</b>
                  {(connectHint(p)?.needs ?? SUBLINE[p]) && (
                    <span className="text-ink-2 text-[13px]">
                      {connectHint(p)?.needs ?? SUBLINE[p]}
                    </span>
                  )}
                </span>
                <ConnectForm
                  platform={p}
                  className={cn(
                    "min-h-11 rounded-xl px-4 text-sm font-semibold",
                    on
                      ? "bg-honey hover:bg-honey-hover text-[#17140F]"
                      : "border-line-strong bg-surface hover:border-honey border",
                  )}
                >
                  Connect
                </ConnectForm>
              </li>
            );
          })}
        </ul>
      )}
      {places.connected && (
        <p className="text-ink-2 inline-flex items-center gap-1.5 text-[13px]">
          <PlatformMark platform={places.connected} size={18} />
          {connected}
          {tenant.name ? ` · ${tenant.name}` : ""} is connected
        </p>
      )}
      <div className="border-line bg-page sticky bottom-0 z-10 -mx-4 mt-auto flex items-center justify-between gap-3 border-t px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        {/* A real way out (onboarding P5, 11 Dec); the free month has started, so it's Today. */}
        <ExitLink how="go_home" to="/today" className={cn(QUIET, "no-underline")}>
          Skip for now
        </ExitLink>
        {canConnect && suggested && (
          <ConnectForm platform={suggested} className={cn(PRIMARY, "gap-2")}>
            <PlatformMark platform={suggested} size={18} />
            Connect {platformLabel(suggested)}
          </ConnectForm>
        )}
      </div>
    </div>
  );
}
