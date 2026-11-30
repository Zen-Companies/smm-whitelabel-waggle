import "server-only";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { offerTrialDays } from "./referrals";
import { billingBanner } from "./banners";
import { BillingPopups, type OutOfReplies, type ReplyUsage } from "./billing-popups";
import type { CarryOnActions } from "./carry-on";
import type { OpenDm } from "./dm-countdown";
import { loadOpenDms } from "./open-dms";
import type { OfferOrg } from "./offer-dialogs";
import { checkoutTrialDays } from "./plans";
import { cyberTag } from "./promotions";
import { loadPromotions } from "./promotions-store";
import { perDayFromWeek, type ReplyPain } from "./reply-pain";
import { getStripe } from "./stripe-client";
import {
  activeAccountsInOrg,
  loadOrgAccess,
  loadPlans,
  loadReplyLimit,
  orgPlanId,
  planLimitsOn,
} from "./usage";
import { freeMonthCapped } from "./access";
import { isPaidPlanId } from "./plans";

// The plan banner and pop-ups for a layout (Walter's flow, 20 Nov). Mounted by the dashboard
// layout (banner on every page) and the setup layout (pop-ups only), so any link to
// `?upgrade=<reason>` opens the upgrade offer over that page and `/inbox?welcome=1` the welcome.

const day = (d: Date) =>
  d.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
const shortDay = (d: Date) =>
  d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** The open brand's customer messages a day (last 7 days) and how many need the owner now. */
async function loadReplyPain(
  db: ServiceClient,
  tenantId: string,
  needsYouStatuses: readonly string[],
  now: Date,
): Promise<ReplyPain> {
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const [week, waiting] = await Promise.all([
    db
      .from("inbound_items")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .gte("received_at", since),
    db
      .from("inbound_items")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .in("status", [...needsYouStatuses]),
  ]);
  return { perDay: perDayFromWeek(week.count ?? 0), waiting: waiting.count ?? 0 };
}

async function loadHostProps(input: {
  orgId: string;
  isOwner: boolean;
  canInvite: boolean;
  tenantId: string | null;
  needsYouStatuses: readonly string[];
}): Promise<{
  org: OfferOrg;
  banner: "out" | "nudge" | null;
  out: OutOfReplies | null;
  usage: ReplyUsage | null;
  openDms: OpenDm[];
}> {
  const { orgId, isOwner, canInvite, tenantId, needsYouStatuses } = input;
  const db = getServiceClient();
  const now = new Date();
  const [{ bill, freePlan, access }, plans, limitsOn, promotions] = await Promise.all([
    loadOrgAccess(db, orgId),
    loadPlans(db),
    planLimitsOn(db),
    loadPromotions(),
  ]);
  // A new organization's free month: 1 account until it pays (board C, 30 Nov).
  const freeMonth =
    limitsOn &&
    bill &&
    isPaidPlanId(bill.plan) &&
    freeMonthCapped({ freePlan, status: bill.status })
      ? {
          plan: bill.plan,
          connected: await activeAccountsInOrg(db, orgId),
          yearly: bill.billing_interval === "year",
        }
      : null;
  // Any free month on a paid plan (Stripe trialing): extra replies can't be bought, so running
  // out or low offers starting the plan now (30 Nov), a Free organization's trial too.
  const trialPlan =
    limitsOn && bill && isPaidPlanId(bill.plan) && bill.status === "trialing"
      ? { plan: bill.plan, yearly: bill.billing_interval === "year" }
      : null;
  // The first paid plan starts with its first month free (24 Nov), as checkout decides it.
  const trial = checkoutTrialDays(bill) !== null;
  const stripe = getStripe();
  const status = limitsOn ? await loadReplyLimit(db, orgId, now) : null;
  const offerDays = await offerTrialDays(db, orgId, bill, now);
  // Locked (no Free plan and no plan yet): the locked screen says it all, no banner.
  const banner = !access.open
    ? null
    : billingBanner({
        limitsOn,
        plan: status?.plan.plan ?? null,
        level: status?.limit.level ?? null,
      });
  const out: OutOfReplies | null =
    banner === "out" && status
      ? {
          resetsOn: day(status.limit.resetsAt),
          resetsKey: status.limit.resetsAt.toISOString().slice(0, 10),
          pain: tenantId
            ? await loadReplyPain(db, tenantId, needsYouStatuses, now)
            : { perDay: 0, waiting: 0 },
        }
      : null;
  const usage: ReplyUsage | null = status
    ? {
        used: status.limit.used,
        allowance: status.limit.allowance,
        resetsOn: shortDay(status.limit.resetsAt),
        reached: status.limit.level === "reached",
      }
    : null;
  // The Try Solo banner's DM countdown (Playbook round 2): only while it can show (Free).
  const openDms =
    banner === "nudge" && tenantId
      ? await loadOpenDms(db, tenantId, needsYouStatuses, now).catch(() => [])
      : [];
  return {
    banner,
    out,
    usage,
    openDms,
    org: {
      orgId,
      isOwner,
      canInvite,
      current: orgPlanId(bill),
      plans,
      trial,
      trialDays: offerDays ?? undefined,
      stripeReady: !!stripe,
      interval: bill?.billing_interval === "year" ? "year" : "month",
      promoTag: cyberTag(now, promotions),
      freeMonth,
      trialPlan,
    },
  };
}

export async function BillingHost({
  orgId,
  isOwner,
  canInvite,
  tenantId = null,
  needsYouStatuses = [],
  connect,
  workerBee,
  writeReplies,
  showBanner = true,
}: {
  orgId: string;
  /** Manages the bill (billing.view). */
  isOwner: boolean;
  /** Can invite people (team.manage). */
  canInvite: boolean;
  /** The open brand, for the out-of-replies numbers (none in setup). */
  tenantId?: string | null;
  /** The Inbox's "need you" statuses (the badge). */
  needsYouStatuses?: readonly string[];
  /** Connect an account (accounts' server action): after paying, the tapped connect carries on. */
  connect?: (formData: FormData) => Promise<void>;
  /** After paying for Worker Bee, that kind is switched on (Reply rules' server action). */
  workerBee?: CarryOnActions["workerBee"];
  /** After paying when out of replies, the messages that waited get replies written. */
  writeReplies?: CarryOnActions["writeReplies"];
  showBanner?: boolean;
}) {
  const props = await loadHostProps({
    orgId,
    isOwner,
    canInvite,
    tenantId,
    needsYouStatuses,
  }).catch((e: unknown) => {
    // Never blocks the page: no banner or pop-up this time.
    console.error("billing: plan banner failed", {
      orgId,
      error: e instanceof Error ? e.message : "unknown",
    });
    return null;
  });
  if (!props) return null;
  return (
    <BillingPopups
      {...props}
      tenantId={tenantId}
      needsYou={needsYouStatuses}
      connect={connect}
      workerBee={workerBee}
      writeReplies={writeReplies}
      showBanner={showBanner}
    />
  );
}
