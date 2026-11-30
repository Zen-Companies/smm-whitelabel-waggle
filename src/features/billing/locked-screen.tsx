import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { lockedBack, lockedCopy, lockedPick } from "./access";
import { auditOrg } from "./billing-store";
import { quietCancelPath } from "./checkout-return";
import { LockedView } from "./locked-view";
import { businessZone, firstChargeAt } from "./first-charge";
import { isCustomPrice, isPaidPlanId, TRIAL, type PaidPlanId } from "./plans";
import { chargeDay } from "./trial-reminder";
import { offerTrialDays } from "./referrals";
import { offerCopy, type OfferCopy } from "./free-month-offer";
import { FreeMonthOfferView } from "./free-month-offer-view";
import {
  preCardRoute,
  seesPreCard,
  TOUR_SEEN_COOKIE,
  tourAgainHref,
  tourSeen,
  type PreCardRoute,
} from "./inbox-tour";
import { InboxTour } from "./inbox-tour-view";
import { billingFromSubscription, planIsLive } from "./subscription";
import { loadCheckoutReturn, looksLikeSessionId } from "./trial-conversion";
import { loadOrgAccess, loadPlans } from "./usage";

// The gate on every dashboard and setup page (no Free plan for new sign-ups, approved 30 Nov):
// an organization without the Free plan and without a free month or a plan can't use the page;
// everyone else sees the page as before. Card before setup: setup's questions connect accounts.
// How an organization is classified: access.ts.
//
// Its Owner (board "Quick tour in the Inbox before the card", approved 1 Dec): /inbox is the
// example Inbox with the 3-step tour (first time), /plan the free-month offer, and every other
// page goes to one of them (inbox-tour.ts). Teammates, and anyone whose free month or plan ended,
// keep the locked card.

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
 * locked screen. Audited. A made-up or someone else's session id opens nothing. Once per request
 * (the layout's gate and the page's share it).
 */
const storeCheckoutReturn = cache(async (orgId: string, sessionId: string): Promise<boolean> => {
  const db = getServiceClient();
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
});

/** The tour and the offer, for a card-first Owner without a free month (approved 1 Dec). */
export interface PreCard {
  route: PreCardRoute;
  orgId: string;
  userId: string;
  /** The plan picked at sign-up, as the site says it. */
  pick: "solo" | "team";
  offer: OfferCopy;
  /** Where Stripe comes back to (success: Free month started; cancel: the gate sends to /plan). */
  back: string;
  tourHref: string;
}

/**
 * The plan picked at sign-up when the address doesn't say (signed in again later): the
 * organization's `signup_plan_picked` history row (recordSignupPlan). Null: none.
 */
async function signupPick(db: ServiceClient, orgId: string): Promise<PaidPlanId | null> {
  const { data } = await db
    .from("organization_audit")
    .select("details")
    .eq("organization_id", orgId)
    .eq("action", "signup_plan_picked")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const plan = (data?.details as { plan?: unknown } | null)?.plan;
  return plan === "business" || plan === "solo" ? plan : null;
}

/**
 * Before the card (approved 1 Dec): what the Owner of a card-first organization without a free
 * month sees on `path`. Null: anyone else, or a page the gate skips. "open": a Stripe return was
 * just stored, so the page shows at once. Never locks anyone out by mistake: a failed check is null.
 */
export async function preCardFor({
  orgId,
  isOwner,
  path,
}: {
  orgId: string;
  isOwner: boolean;
  path: string;
}): Promise<PreCard | "open" | null> {
  if (gateSkips(path)) return null;
  const { access, bill } = await orgAccessNow(orgId).catch(() => ({
    access: { open: true as const },
    bill: null,
  }));
  if (!seesPreCard({ access, isOwner })) return null;
  const db = getServiceClient();
  const url = new URL(path || "/", "http://waggle.local");
  const sessionId = url.searchParams.get("session_id");
  if (
    url.searchParams.get("checkout") === "done" &&
    looksLikeSessionId(sessionId) &&
    (await storeCheckoutReturn(orgId, sessionId).catch(() => false))
  ) {
    return "open";
  }
  const named = url.searchParams.has("start") || url.searchParams.has("pick");
  const [plans, offerDays, user, jar, stored] = await Promise.all([
    loadPlans(db),
    offerTrialDays(db, orgId, bill, new Date()),
    getCurrentUser(),
    cookies(),
    named ? null : signupPick(db, orgId).catch(() => null),
  ]);
  // The address's pick wins; else the one stored at sign-up; else Solo.
  if (stored === "business") url.searchParams.set("pick", "team");
  const pick = lockedPick(url.searchParams, plans);
  const cardRefused = !!bill?.card_refused_at;
  // The day the first charge would be if the free month started now (#125).
  const zone = businessZone(await viewerTimeZone(), bill?.time_zone);
  const chargeOn = chargeDay(
    firstChargeAt({ start: new Date(), freeDays: offerDays ?? TRIAL.days, timeZone: zone }),
    zone,
  );
  const sitePick = pick === "business" ? "team" : "solo";
  return {
    // A refused card has been to Stripe already: straight to /plan, where it's said.
    route: preCardRoute(
      `${url.pathname}${url.search}`,
      cardRefused || tourSeen(jar.get(TOUR_SEEN_COOKIE)?.value, user.id),
    ),
    orgId,
    userId: user.id,
    pick: sitePick,
    offer: offerCopy(plans, {
      pick,
      trialDays: offerDays ?? undefined,
      chargeOn,
      cardRefused,
    }),
    // Stripe's success opens Free month started on /welcome; its cancel (and a refused card)
    // comes back through the gate to /plan, with the pick.
    back: lockedBack("/welcome", pick),
    tourHref: tourAgainHref(sitePick),
  };
}

/** The tour or the offer, in place of the page (any other page redirects to one of them). */
export function PreCardPage({
  pre,
  signOut,
  aside,
}: {
  pre: PreCard;
  signOut: () => Promise<void>;
  aside?: React.ReactNode;
}) {
  if (pre.route.kind === "redirect") redirect(pre.route.to);
  if (pre.route.kind === "tour") {
    return (
      <InboxTour userId={pre.userId} pick={pre.pick}>
        {aside}
      </InboxTour>
    );
  }
  return (
    <FreeMonthOfferView
      orgId={pre.orgId}
      copy={pre.offer}
      back={pre.back}
      tourHref={pre.tourHref}
      signOut={signOut}
    >
      {aside}
    </FreeMonthOfferView>
  );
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
  // The card-first Owner before the card: the tour, the offer, or a redirect to one of them.
  const pre = await preCardFor({ orgId, isOwner, path });
  if (pre === "open") return children;
  if (pre) return <PreCardPage pre={pre} signOut={signOut} aside={aside} />;

  const { access, bill } = await orgAccessNow(orgId).catch((e: unknown) => {
    // Never locks anyone out by mistake: the page shows as before.
    console.error("billing: access check failed", {
      orgId,
      error: e instanceof Error ? e.message : "unknown",
    });
    return { access: { open: true as const }, bill: null };
  });
  if (access.open) return children;

  // Teammates of an organization not started yet, and anyone whose free month or plan ended.
  const db = getServiceClient();
  const url = new URL(path || "/", "http://waggle.local");
  const [plans, offerDays] = await Promise.all([
    loadPlans(db),
    access.reason === "start" ? offerTrialDays(db, orgId, bill, new Date()) : null,
  ]);
  const unpaid = bill && (bill.status === "past_due" || bill.status === "unpaid");
  const pick = lockedPick(url.searchParams, plans);
  const copy = lockedCopy(access.reason, plans, {
    isOwner,
    trialDays: offerDays ?? undefined,
    unpaidPlan: unpaid && isPaidPlanId(bill.plan) && !isCustomPrice(bill.plan) ? bill.plan : null,
    pick,
  });
  const here = quietCancelPath(`${url.pathname}${url.search}`) ?? "/welcome";
  const back = lockedBack(here, pick);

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
