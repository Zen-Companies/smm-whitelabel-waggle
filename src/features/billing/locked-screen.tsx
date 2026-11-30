import "server-only";
import { cache } from "react";
import { parseStartParam, START_PLAN_ID } from "@/lib/checkout-link";
import { getServiceClient } from "@/lib/supabase/service";
import { lockedCopy } from "./access";
import { successReason } from "./banners";
import { quietCancelPath } from "./checkout-return";
import { LockedView } from "./locked-view";
import { businessZone, firstChargeAt } from "./first-charge";
import { checkoutAllowed, isCustomPrice, isPaidPlanId, TRIAL } from "./plans";
import { chargeDay } from "./trial-reminder";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { offerTrialDays } from "./referrals";
import { AutoCheckout } from "./start-checkout-view";
import { loadOrgAccess, loadPlans } from "./usage";

// The gate on every dashboard and setup page (no Free plan for new sign-ups, approved 30 Nov):
// an organization without the Free plan and without a free month or a plan sees the locked screen
// instead of the page; everyone else sees the page as before. Card before setup: setup's
// questions connect accounts. How an organization is classified: access.ts.

/** Once per request (the layout's gate and its pop-ups share it). */
export const orgAccessNow = cache((orgId: string) => loadOrgAccess(getServiceClient(), orgId));

/** Pages that stay open while locked: Staff pages, and managing organizations and requests. */
export function gateSkips(path: string): boolean {
  return /^\/(admin|orgs|requests)(\/|$|\?)/.test(path);
}

export async function AccessGate({
  orgId,
  isOwner,
  path,
  signOut,
  aside,
  noAuto = false,
  children,
}: {
  orgId: string;
  /** Manages the bill (billing.view): only they can start a plan. */
  isOwner: boolean;
  /** The page asked for, with its query (the proxy's header). */
  path: string;
  signOut: () => Promise<void>;
  /** Above the locked card (invites waiting for this login). */
  aside?: React.ReactNode;
  /** Don't open Stripe by itself (someone with an invite to a team chooses first). */
  noAuto?: boolean;
  children: React.ReactNode;
}) {
  if (gateSkips(path)) return children;
  const { access, bill } = await orgAccessNow(orgId).catch((e: unknown) => {
    // Never locks anyone out by mistake: the page shows as before.
    console.error("billing: access check failed", {
      orgId,
      error: e instanceof Error ? e.message : "unknown",
    });
    return { access: { open: true as const }, bill: null };
  });
  if (access.open) return children;

  const db = getServiceClient();
  const [plans, offerDays] = await Promise.all([
    loadPlans(db),
    access.reason === "start" ? offerTrialDays(db, orgId, bill, new Date()) : null,
  ]);
  const unpaid = bill && (bill.status === "past_due" || bill.status === "unpaid");
  // The day the first charge would be if the free month started now (Jason, 30 Nov).
  const zone = businessZone(await viewerTimeZone(), bill?.time_zone);
  const chargeOn =
    access.reason === "start"
      ? chargeDay(
          firstChargeAt({ start: new Date(), freeDays: offerDays ?? TRIAL.days, timeZone: zone }),
          zone,
        )
      : null;
  const copy = lockedCopy(access.reason, plans, {
    isOwner,
    trialDays: offerDays ?? undefined,
    unpaidPlan: unpaid && isPaidPlanId(bill.plan) && !isCustomPrice(bill.plan) ? bill.plan : null,
    chargeOn,
    // The last card was refused for the free month (card-check.ts): said in place.
    cardRefused: access.reason === "start" && !!bill?.card_refused_at,
  });
  const url = new URL(path || "/", "http://waggle.local");
  const back = quietCancelPath(`${url.pathname}${url.search}`) ?? "/welcome";
  // Right after sign-up (/welcome?start=solo, or team): Stripe's free-month checkout opens by
  // itself (board A, step 3). Backing out comes back here, to the locked screen.
  const start = parseStartParam(url.searchParams.get("start"));
  const autoPlan =
    start &&
    !noAuto &&
    access.reason === "start" &&
    isOwner &&
    checkoutAllowed(plans[START_PLAN_ID[start]])
      ? START_PLAN_ID[start]
      : null;
  return (
    <LockedView
      orgId={orgId}
      copy={copy}
      back={back}
      restart={access.reason !== "start"}
      signOut={signOut}
    >
      {aside}
      {autoPlan && (
        <AutoCheckout
          orgId={orgId}
          planId={autoPlan}
          planName={plans[autoPlan].name}
          back={back}
          reason={successReason(autoPlan)}
          quietCancel
        />
      )}
    </LockedView>
  );
}
