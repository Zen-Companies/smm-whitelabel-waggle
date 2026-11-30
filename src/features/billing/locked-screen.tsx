import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { lockedBack, lockedCopy, lockedPick } from "./access";
import { auditOrg } from "./billing-store";
import { quietCancelPath } from "./checkout-return";
import { LockedView } from "./locked-view";
import { businessZone, firstChargeAt } from "./first-charge";
import { isCustomPrice, isPaidPlanId, TRIAL } from "./plans";
import { chargeDay } from "./trial-reminder";
import { offerTrialDays } from "./referrals";
import { DEMO_SEEN_COOKIE, demoSeen, firstWordOf, startScreenCopy } from "./start-screen";
import { StartScreenView } from "./start-screen-view";
import { billingFromSubscription, planIsLive } from "./subscription";
import { loadCheckoutReturn, looksLikeSessionId } from "./trial-conversion";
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

/**
 * Back from Stripe with Start my free month's checkout (card-first, 30 Nov): when Stripe confirms
 * the session started this organization's free month, it's stored now (the webhook still has the
 * last word, as the success pop-up does), so Free month started opens at once instead of the
 * locked screen. Audited. A made-up or someone else's session id opens nothing.
 */
async function storeCheckoutReturn(
  db: ServiceClient,
  orgId: string,
  sessionId: string,
): Promise<boolean> {
  const back = await loadCheckoutReturn(sessionId, orgId);
  if (!back) return false;
  const row = billingFromSubscription(back.subscription);
  if (!planIsLive(row.status)) return false;
  const { error } = await db
    .from("org_billing")
    .update({ ...row, updated_at: new Date().toISOString() })
    .eq("organization_id", orgId)
    .eq("stripe_customer_id", row.stripe_customer_id);
  if (error) return false;
  const user = await getCurrentUser();
  await auditOrg(db, orgId, "billing.checkout_returned", user.id, {
    plan: back.conversion.plan,
    kind: back.conversion.kind,
    via: "start_screen",
  });
  return true;
}

export async function AccessGate({
  orgId,
  isOwner,
  path,
  signOut,
  aside,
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
  const url = new URL(path || "/", "http://waggle.local");
  const sessionId = url.searchParams.get("session_id");
  if (
    access.reason === "start" &&
    url.searchParams.get("checkout") === "done" &&
    looksLikeSessionId(sessionId) &&
    (await storeCheckoutReturn(db, orgId, sessionId).catch(() => false))
  ) {
    return children;
  }
  const [plans, offerDays] = await Promise.all([
    loadPlans(db),
    access.reason === "start" ? offerTrialDays(db, orgId, bill, new Date()) : null,
  ]);
  const unpaid = bill && (bill.status === "past_due" || bill.status === "unpaid");
  // Right after sign-up (/welcome?start=solo, or team): the picked plan is ready on Start my free
  // month, and Stripe opens only when the Owner taps it (30 Nov). Backing out comes back here.
  const pick = lockedPick(url.searchParams, plans);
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
    pick,
    chargeOn,
    // The last card was refused for the free month (card-check.ts): said in place.
    cardRefused: access.reason === "start" && !!bill?.card_refused_at,
  });
  const here = quietCancelPath(`${url.pathname}${url.search}`) ?? "/welcome";
  const back = lockedBack(here, pick);

  // Card-first (board approved 30 Nov): the Owner's start screen, with "Waggle in 10 seconds"
  // first, once per login. Stripe's success lands on /welcome (Free month started), its cancel
  // back on this screen.
  // A card refused for the free month keeps free-month-final's "Use another card" screen.
  if (access.reason === "start" && isOwner && !bill?.card_refused_at) {
    const [user, jar] = await Promise.all([getCurrentUser(), cookies()]);
    const start = startScreenCopy(plans, {
      pick,
      firstName: firstWordOf(user.user_metadata?.full_name, user.email),
      trialDays: offerDays ?? undefined,
      chargeOn,
    });
    return (
      <StartScreenView
        orgId={orgId}
        userId={user.id}
        copy={start}
        back={lockedBack("/welcome", pick)}
        otherHref={start.other ? lockedBack(here, start.other.plan) : null}
        demo={!demoSeen(jar.get(DEMO_SEEN_COOKIE)?.value, user.id)}
        signOut={signOut}
      >
        {aside}
      </StartScreenView>
    );
  }

  return (
    <LockedView
      orgId={orgId}
      copy={copy}
      back={back}
      restart={access.reason !== "start"}
      signOut={signOut}
    >
      {aside}
    </LockedView>
  );
}
