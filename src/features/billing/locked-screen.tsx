import "server-only";
import { parseStartParam } from "@/lib/checkout-link";
import { redirect } from "next/navigation";
import { cache } from "react";
import { recordJourney, recordScreen, screenOfPath } from "@/lib/journey";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient } from "@/lib/supabase/service";
import { lockedBack, lockedCopy, lockedPick, type LockReason } from "./access";
import { auditOrg, type BillingRecord } from "./billing-store";
import { quietCancelPath } from "./checkout-return";
import { LockedView } from "./locked-view";
import { isCustomPrice, isPaidPlanId } from "./plans";
import { offerTrialDays } from "./referrals";
import { preCardRoute, seesPreCard, type PreCardRoute } from "./pre-card";
import { billingFromSubscription, planIsLive } from "./subscription";
import { loadCheckoutReturn, looksLikeSessionId } from "./trial-conversion";
import { loadOrgAccess, loadPlans } from "./usage";
import { PromoPass } from "./promo-surfaces";
import { YourPlanSection } from "./your-plan-view";

// The gate on every dashboard and setup page (no Free plan for new sign-ups, approved 30 Nov):
// an organization without the Free plan and without a free month or a plan can't use the page;
// everyone else sees the page as before. Card before setup: setup's questions connect accounts.
// How an organization is classified: access.ts.
//
// Its Owner (before the card: /plan only, decided 1 Dec): /plan is the free-month offer and every
// other page redirects there (pre-card.ts). No tour, no example Inbox. Teammates, and anyone whose
// free month or plan ended, keep the locked card.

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

/** Before the card, a card-first Owner without a free month sees Your plan itself (1 Dec). */
export interface PreCard {
  route: PreCardRoute;
  org: { id: string; name: string };
  /** #125's card check refused the last card: said above the plans. */
  cardRefused: boolean;
  /** Team picked on the site (?start=team / ?pick=team): highlighted; else Solo. */
  highlight?: "business";
}

/**
 * Before the card (/plan only, 1 Dec): what the Owner of a card-first organization without a free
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
  const { data: org } = await db.from("organizations").select("name").eq("id", orgId).maybeSingle();
  return {
    // Every page but /plan redirects there (a refused card is said on /plan).
    route: preCardRoute(`${url.pathname}${url.search}`),
    org: { id: orgId, name: org?.name ?? "" },
    cardRefused: !!bill?.card_refused_at,
    ...(parseStartParam(url.searchParams.get("start") ?? url.searchParams.get("pick")) === "team"
      ? { highlight: "business" as const }
      : {}),
  };
}

export type OrgGate =
  | { kind: "open" }
  /** The card-first Owner before the card: the offer on /plan, or a redirect to it. */
  | { kind: "preCard"; pre: PreCard }
  /** Teammates of an organization not started yet, and anyone whose free month or plan ended. */
  | { kind: "locked"; reason: LockReason; bill: BillingRecord | null };

/** What AccessGate does for this organization on `path` (the phone app asks it too). */
export async function accessGateFor({
  orgId,
  isOwner,
  path,
}: {
  orgId: string;
  isOwner: boolean;
  path: string;
}): Promise<OrgGate> {
  if (gateSkips(path)) return { kind: "open" };
  const pre = await preCardFor({ orgId, isOwner, path });
  if (pre === "open") return { kind: "open" };
  if (pre) return { kind: "preCard", pre };
  try {
    const { access, bill } = await orgAccessNow(orgId);
    return access.open ? { kind: "open" } : { kind: "locked", reason: access.reason, bill };
  } catch (e) {
    // Never locks anyone out by mistake: the page shows as before.
    console.error("billing: access check failed", {
      orgId,
      error: e instanceof Error ? e.message : "unknown",
    });
    return { kind: "open" };
  }
}

/**
 * /plan before the card: the real Your plan page (its plans, prices and Start my free month),
 * not a copy of it (Febron, 1 Dec). Any other page redirects to /plan.
 */
export function PreCardPage({ pre, aside }: { pre: PreCard; aside?: React.ReactNode }) {
  if (pre.route.kind === "redirect") redirect(pre.route.to);
  return (
    <main className="mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-4 py-5 md:px-8 md:py-6">
      {aside}
      {pre.cardRefused && (
        <p role="alert" className="danger-box m-0">
          <b className="font-semibold">This card can&apos;t be used for the free month.</b> Please
          use a debit or credit card. Nothing was charged.
        </p>
      )}
      {/* The promotion's pass (e.g. Cyber Monday), not the moving top bar. */}
      <PromoPass orgId={pre.org.id} />
      <YourPlanSection org={{ ...pre.org, isOwner: true }} preCard highlight={pre.highlight} />
    </main>
  );
}

/** The step this page view is (journey_steps); never stops the page. */
async function journeyOnGate(input: { orgId: string; path: string; preCard: boolean }) {
  const view = input.preCard
    ? { screen: "plan_before_card" as const, part: null }
    : screenOfPath(input.path);
  const cancelled =
    new URL(input.path || "/", "http://waggle.local").searchParams.get("checkout") === "cancelled";
  if (!view && !cancelled) return;
  const user = await getCurrentUser().catch(() => null);
  if (!user) return;
  const db = getServiceClient();
  if (view) await recordScreen(db, { userId: user.id, organizationId: input.orgId, ...view });
  if (cancelled)
    await recordJourney(db, {
      userId: user.id,
      organizationId: input.orgId,
      step: "checkout_cancelled",
      details: { from: view?.screen ?? null },
    });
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
  const gate = await accessGateFor({ orgId, isOwner, path });
  // P0 D2 (1 Dec): each screen's first view, and coming back from Stripe without a card.
  await journeyOnGate({
    orgId,
    path,
    preCard: gate.kind === "preCard" && gate.pre.route.kind !== "redirect",
  });
  if (gate.kind === "open") return children;
  if (gate.kind === "preCard") return <PreCardPage pre={gate.pre} aside={aside} />;

  const { reason, bill } = gate;
  const db = getServiceClient();
  const url = new URL(path || "/", "http://waggle.local");
  const [plans, offerDays] = await Promise.all([
    loadPlans(db),
    reason === "start" ? offerTrialDays(db, orgId, bill, new Date()) : null,
  ]);
  const unpaid = bill && (bill.status === "past_due" || bill.status === "unpaid");
  const pick = lockedPick(url.searchParams, plans);
  const copy = lockedCopy(reason, plans, {
    isOwner,
    trialDays: offerDays ?? undefined,
    unpaidPlan: unpaid && isPaidPlanId(bill.plan) && !isCustomPrice(bill.plan) ? bill.plan : null,
    pick,
  });
  const here = quietCancelPath(`${url.pathname}${url.search}`) ?? "/connect";
  const back = lockedBack(here, pick);

  return (
    <LockedView
      orgId={orgId}
      copy={copy}
      back={back}
      restart={reason !== "start"}
      signOut={signOut}
    >
      {aside}
    </LockedView>
  );
}
