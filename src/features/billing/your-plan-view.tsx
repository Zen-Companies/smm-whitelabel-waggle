import { Suspense } from "react";
import { UsageAtCostCard } from "./usage-at-cost-card";
import { CombMeter, PlanBees, RestingBee, TrialCells } from "@/components/app/bee-plan";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { freeMonthExtraNote } from "./free-month-extras-copy";
import { loadBilling, loadFreePlan, loadTopUps, type BillingRecord } from "./billing-store";
import {
  buyTopUpNow,
  changeExtraAccounts,
  choosePlan,
  openBillingPortal,
  setAutoTopUp,
} from "./plan-actions";
import { PlanButton, PlanCards, TopUpButton, type PlanCardData } from "./plan-forms";
import { offerTrialDays } from "./referrals";
import { cardLabel } from "./auto-top-up";
import {
  accountAllowance,
  EXTRAS,
  checkoutTrialDays,
  customPriceLine,
  isCustomPrice,
  isPaidPlanId,
  perDay,
  planBullets,
  postingBullets,
  ordinal,
  workerBeeFirst,
  PLAN_IDS,
  PLANS,
  storedTrialDays,
  startTrialLabel,
  TRIAL,
  trialIsMonth,
  type PaidPlanId,
  type Plan,
  type PlanId,
  UNCOUNTED_FILTER,
} from "./plans";
import { UpgradeLink } from "./upgrade-link";
import { UPGRADE, upgradeCopy, upgradeLabel, upgradeLine, type UpgradeReason } from "./upgrade";
import { NEVER_DARK, replyLimit, replyLimitNote } from "./reply-limit";
import { getStripe } from "./stripe-client";
import { planIsLive } from "./subscription";
import { chargeDay, firstChargeLine } from "./trial-reminder";
import { loadPlans, loadReplyLimit } from "./usage";

// Settings → Organization → Your plan (T86; approved 17 Nov, canvas "Settings · Your plan, with
// the bee"). One page for the plan, what's used and every extra, self-serve. Owners see it all;
// others see what's counted, not the card.

/** A month's reset (midnight UTC on the 1st): said in UTC so it never reads as the 30th. */
const day = (d: Date | string) =>
  new Date(d).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

/** A trial's or a period's end, in the viewer's time zone: the day Stripe charges there. */
const dayIn = (d: Date | string, timeZone: string) =>
  new Date(d).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone });

export interface YourPlanOrg {
  id: string;
  name: string;
  /** The Owner manages the bill (billing.view). */
  isOwner: boolean;
}

async function loadCounts(
  db: ServiceClient,
  orgId: string,
): Promise<{ brands: number; accounts: number }> {
  const { data: brands } = await db
    .from("tenants")
    .select("id")
    .eq("organization_id", orgId)
    .is("offboarded_at", null);
  const ids = (brands ?? []).map((b) => b.id);
  if (ids.length === 0) return { brands: 0, accounts: 0 };
  const { count } = await db
    .from("social_accounts")
    .select("id", { count: "exact", head: true })
    .in("tenant_id", ids)
    .eq("status", "active")
    .not("platform", "in", UNCOUNTED_FILTER);
  return { brands: ids.length, accounts: count ?? 0 };
}

async function ownerNames(db: ServiceClient, orgId: string): Promise<string> {
  const { data } = await db.rpc("organization_team", { p_org: orgId });
  const names = (data ?? []).filter((m) => m.role === "owner").map((m) => m.full_name ?? m.email);
  return names.join(" and ") || "the Owner";
}

/** One hexagon a day fits a short trial; a free month says it in words only. */
const TRIAL_CELLS_MAX = 7;

/** Pure: which day of the trial it is (1..length), from when it ends (30 days: the free month). */
export function trialDay(trialEndsAt: Date, now: Date, length: number = TRIAL.days): number {
  const start = trialEndsAt.getTime() - length * 86_400_000;
  return Math.min(length, Math.max(1, Math.ceil((now.getTime() - start) / 86_400_000)));
}

/** Pure: what the plan costs, said the way the header says it. */
export function priceLine(bill: Pick<BillingRecord, "plan" | "billing_interval">): {
  line: string;
  chargeUsd: number;
} {
  const plan = isPaidPlanId(bill.plan) ? PLANS[bill.plan] : PLANS.business;
  // Business: a custom price set on the call (24 Nov), never a number here.
  if (isCustomPrice(plan.id)) {
    return { line: "Custom price, set with you on a call · no contract.", chargeUsd: 0 };
  }
  if (bill.billing_interval === "year" && plan.yearlyUsd !== null) {
    return {
      line: `$${plan.yearlyUsd} a year. Paid yearly · no contract.`,
      chargeUsd: plan.yearlyUsd,
    };
  }
  return {
    line: `$${plan.monthlyUsd} a month. Paid monthly · no contract.`,
    chargeUsd: plan.monthlyUsd,
  };
}

function Row({
  label,
  value,
  children,
}: {
  label: string;
  value: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="border-line flex flex-wrap items-center justify-between gap-3 border-t py-3">
      <span className="text-ink-2">{label}</span>
      <span className="flex flex-wrap items-center justify-end gap-3">
        {value}
        {children}
      </span>
    </div>
  );
}

/** The saved card's label, or null (Stripe not set up, no card, or Stripe didn't answer). */
async function loadCardLabel(bill: BillingRecord): Promise<string | null> {
  const stripe = getStripe();
  if (!stripe) return null;
  try {
    return await cardLabel(stripe, bill);
  } catch {
    return null;
  }
}

export async function YourPlanSection({
  org,
  notice,
  upgrade,
  preCard = false,
  highlight,
  connect = null,
  lead = "platforms",
  only,
  next,
}: {
  /**
   * Before the card: why they came. From a paid feature the plans lead with Worker Bee (2 Dec);
   * from setup's 3 saved posts with posting (quiet accounts, 4 Dec).
   */
  lead?: "platforms" | "ai" | "posts";
  /** Before the card: only this paid plan's card (the others behind a link on the page). */
  only?: PaidPlanId;
  /** Before the card: where the picker's checkout returns (setup's saved posts: "next-posts"). */
  next?: string;
  org: YourPlanOrg;
  /** Before the card: the platform to connect right after it (a + chip's ?connect=). */
  connect?: string | null;
  /** Before the card (1 Dec): just the plans to start the free month, no Free block or intro. */
  preCard?: boolean;
  /** Before the card: the plan picked on the site, highlighted. */
  highlight?: PlanId;
  /** From Stripe's return: "done" or "cancelled" after checkout, "top_up" after buying more. */
  notice?: "done" | "cancelled" | "top_up";
  /** Opened from a limit: the upgrade screen for it on top (Free plan, 20 Nov). */
  upgrade?: UpgradeReason;
}) {
  const db = getServiceClient();
  const now = new Date();
  const [bill, counts, owners, plans, zone, freePlan] = await Promise.all([
    loadBilling(db, org.id),
    loadCounts(db, org.id),
    ownerNames(db, org.id),
    loadPlans(db),
    viewerTimeZone(),
    loadFreePlan(db, org.id),
  ]);
  const localDay = (d: Date | string) => dayIn(d, zone);
  const { accounts } = counts;
  const live = !!bill && planIsLive(bill.status) && isPaidPlanId(bill.plan);
  const planId: PaidPlanId | null = live && isPaidPlanId(bill!.plan) ? bill!.plan : null;
  const fields = { orgId: org.id };

  // No Free plan for new sign-ups (30 Nov): Free is offered only where the organization has it.
  const cards: PlanCardData[] = PLAN_IDS.filter((id) => freePlan || id !== "free")
    .filter((id) => !only || id === "free" || id === only)
    .map((id) => ({
      id,
      name: plans[id].name,
      monthlyUsd: plans[id].monthlyUsd,
      yearlyUsd: plans[id].yearlyUsd,
      forSale: plans[id].forSale,
      bullets:
        lead === "ai"
          ? workerBeeFirst(planBullets(plans[id]))
          : lead === "posts" && id !== "free"
            ? postingBullets(plans[id])
            : planBullets(plans[id]),
      ...(isCustomPrice(id) ? { customLine: customPriceLine(plans[id]) } : {}),
    }));
  // The first paid plan starts with its first month free, with a card (Pricing Bible, 24 Nov).
  const firstTime = checkoutTrialDays(bill) !== null;
  // Promotions and banked referral months can make it longer, said everywhere the trial is.
  const offerDays = (await offerTrialDays(db, org.id, bill, now)) ?? TRIAL.days;
  const freeWords = offerDays === TRIAL.days ? "first month free" : `${offerDays} days free`;

  const intro = (
    <div className="flex flex-col gap-1">
      <h2 className="section-title">Your plan</h2>
      <p className="text-ink-2">
        One plan for the whole of {org.name}, covering all its brands.{" "}
        {org.isOwner ? "You manage it as its Owner." : `Managed by ${owners} (Owner).`}
      </p>
    </div>
  );

  // Free (19 Nov): no paid plan, or it ended. What's used, the upgrade, then the plans.
  if (!planId || !bill) {
    const ended = bill?.status === "canceled" && bill.current_period_end;
    const free = plans.free;
    const status = await loadReplyLimit(db, org.id, now);
    const limit = status?.limit ?? replyLimit(0, free.replies, now);
    return (
      <div className="flex max-w-[1100px] flex-col gap-5">
        {!preCard && intro}
        {notice === "done" && (
          <p
            className="border-honey-border bg-honey-tint rounded-xl border px-4 py-3 text-sm"
            role="status"
          >
            <b>Thanks!</b> Stripe is confirming your plan. This page shows it in a few seconds:
            reload if it doesn&apos;t.
          </p>
        )}
        {notice === "cancelled" && (
          <p className="text-ink-2 text-sm" role="status">
            Nothing was charged. You&apos;re still on Free.
          </p>
        )}
        {/* A limit's ?upgrade= opens the upgrade pop-up over this page on Free (23 Nov). */}
        {!preCard && (
          <section className="card hexbg border-honey-border flex flex-col gap-4 border p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-5">
                <PlanBees plan="free" />
                <div className="flex flex-col gap-1">
                  <h3 className="font-display text-[30px] leading-tight font-semibold">Free</h3>
                  <span className="text-ink-2 text-sm">
                    {ended
                      ? `Your paid plan ended on ${localDay(bill!.current_period_end!)}. You’re on Free now: everything you set up is still here.`
                      : "No card, no time limit. Waggle drafts, you approve."}
                  </span>
                </div>
              </div>
              {org.isOwner && getStripe() && (
                <PlanButton
                  action={choosePlan}
                  fields={{ ...fields, plan: "solo", interval: "month" }}
                  label={
                    firstTime
                      ? `Try ${plans.solo.name}: ${freeWords}`
                      : `Upgrade to ${plans.solo.name}`
                  }
                  pendingLabel="Starting…"
                  honey
                />
              )}
            </div>
            {org.isOwner && getStripe() && firstTime && (
              <span className="meta">
                {freeWords[0]!.toUpperCase() + freeWords.slice(1)}, then ${plans.solo.monthlyUsd} a
                month ({perDay(plans.solo.monthlyUsd)}). We email you 3 days before the first
                charge; cancel before then and you pay nothing.
              </span>
            )}
            <div className="text-ink-2 flex flex-wrap items-center gap-x-8 gap-y-3 text-sm">
              <span className="flex items-center gap-3">
                <CombMeter used={limit.used} allowance={limit.allowance} size={11} />
                <span>
                  <b className="text-ink">
                    {limit.used} of {limit.allowance}
                  </b>{" "}
                  replies this month · resets {day(limit.resetsAt)}
                </span>
              </span>
              <span>
                <b className="text-ink">
                  {accounts} of {free.accounts}
                </b>{" "}
                account{free.accounts === 1 ? "" : "s"} connected
              </span>
            </div>
            <span className="meta">
              Replies count when you approve a draft. Extra accounts (${EXTRAS.accountUsd} each) and
              reply top-ups (${EXTRAS.topUp.usd} for {EXTRAS.topUp.replies}) are on paid plans.{" "}
              {upgradeLine("top_up")}
            </span>
            {org.isOwner && (
              <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <UpgradeLink reason="accounts" className="action-link">
                  Connect more accounts
                </UpgradeLink>
                <UpgradeLink reason="replies" className="action-link">
                  Get more replies
                </UpgradeLink>
              </span>
            )}
          </section>
        )}
        {getStripe() ? (
          <section id="change-plan" className="flex scroll-mt-6 flex-col gap-3">
            <h3 className={preCard ? "section-title" : "text-base font-semibold"}>
              {preCard ? "Pick your plan" : "Plans"}
            </h3>
            <PlanCards
              orgId={org.id}
              plans={cards}
              current="free"
              currentInterval={null}
              live={false}
              mayChange={org.isOwner}
              trial={firstTime}
              trialDays={offerDays}
              freeLine={`${limit.used} of ${limit.allowance} AI replies used this month`}
              compact={preCard}
              highlight={highlight}
              // The picker (approved 2 Dec): Cancel comes back to it; paying connects the platform.
              extraFields={
                preCard
                  ? { from: "picker", ...(connect ? { connect } : {}), ...(next ? { next } : {}) }
                  : undefined
              }
              action={choosePlan}
            />
            {/* Walter's "one more for $10" (approved 2 Dec): information only; the charge happens
                once they're on Solo and connect one past its platforms. */}
            {preCard && plans.solo.forSale && (
              <p className="border-honey-border bg-honey-tint text-ink m-0 rounded-xl border border-dashed px-4 py-2.5 text-sm">
                <b>
                  On {plans.solo.name}, need a {ordinal(plans.solo.accounts + 1)} platform?
                </b>{" "}
                Add one for ${EXTRAS.accountUsd} a month, any time, in one tap. No new card.
              </p>
            )}
            <span className="meta">
              {preCard
                ? "$0 today. Cancel before your first bill and you won’t pay a thing. We’ll email you 3 days before."
                : firstTime
                  ? "Cancel any time and you go back to Free."
                  : "Paid plans are charged at checkout. Cancel any time and you go back to Free."}
            </span>
          </section>
        ) : (
          <p className="meta">Paid plans aren&apos;t set up on this server yet.</p>
        )}
        {!org.isOwner && (
          <p className="meta">You see what&apos;s counted, not the card or invoices.</p>
        )}
      </div>
    );
  }

  const plan = plans[planId];
  const status = await loadReplyLimit(db, org.id, now);
  const limit = status?.limit ?? replyLimit(0, plan.replies, now);
  const note = replyLimitNote(limit, planId);
  const [topUps, card] = await Promise.all([
    loadTopUps(db, org.id, plan.replies, now),
    org.isOwner ? loadCardLabel(bill) : Promise.resolve(null),
  ]);
  // The free month is the full plan (Jason, 30 Nov): its accounts and extras as on any plan.
  const freeMonth = bill.status === "trialing";
  const allowance = accountAllowance(plan, bill.extra_accounts);
  const price = priceLine(bill);
  // The first charge after the free month: the plan, any extra accounts for the month ahead, and
  // the free days those extras were connected (pending on the first bill, free-month-extras.ts).
  const firstCharge =
    price.chargeUsd +
    bill.extra_accounts * EXTRAS.accountUsd * (bill.billing_interval === "year" ? 12 : 1) +
    (freeMonth ? Math.max(0, bill.trial_extra_cents) / 100 : 0);
  // A trial from before its length was stored is the old 7-day one, never the free month.
  const trialLength = storedTrialDays(bill);
  // Pricing Bible (24 Nov): the billing date shown in the app, "First charge: December 24 ($49)".
  const chargeLine =
    bill.status === "trialing" && bill.trial_ends_at && !bill.cancel_at_period_end
      ? firstChargeLine(bill.trial_ends_at, Math.round(firstCharge * 100), zone)
      : null;
  const perCell = Math.round(limit.allowance / 10);

  return (
    <div className="flex max-w-[960px] flex-col gap-5">
      {intro}
      {notice === "done" && (
        <p
          className="border-honey-border bg-honey-tint rounded-xl border px-4 py-3 text-sm"
          role="status"
        >
          <b>You&apos;re on {plan.name}.</b> Waggle keeps writing replies for all of {org.name}
          &apos;s brands.
        </p>
      )}
      {notice === "top_up" && (
        <p
          className="border-honey-border bg-honey-tint rounded-xl border px-4 py-3 text-sm"
          role="status"
        >
          <b>{EXTRAS.topUp.replies} more replies are on their way.</b> They show here in a few
          seconds, and Stripe emails the receipt.
        </p>
      )}

      {upgrade && PLAN_IDS.indexOf(UPGRADE[upgrade].plan) > PLAN_IDS.indexOf(planId) && (
        <UpgradePanel
          reason={upgrade}
          orgId={org.id}
          isOwner={org.isOwner}
          owners={owners}
          plans={plans}
          live
          interval={bill.billing_interval === "year" ? "year" : "month"}
        />
      )}

      {bill.status === "past_due" && (
        <section className="border-danger/40 bg-danger-soft flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3">
          <span className="text-sm">
            <b>Your last payment didn&apos;t go through.</b> Stripe tries again over the next days.
            Update your card so Waggle keeps writing.
          </span>
          {org.isOwner && (
            <PlanButton action={openBillingPortal} fields={fields} label="Update card" honey />
          )}
        </section>
      )}

      {bill.status === "trialing" && bill.trial_ends_at && (
        <section className="border-honey-border bg-honey-tint flex flex-wrap items-center gap-4 rounded-xl border px-4 py-3">
          {/* One hexagon a day fits a short trial; the free month says it in words only. */}
          {trialLength <= TRIAL_CELLS_MAX && (
            <TrialCells
              day={trialDay(new Date(bill.trial_ends_at), now, trialLength)}
              of={trialLength}
            />
          )}
          <span className="min-w-[240px] flex-1 text-sm">
            <b>
              {trialIsMonth(trialLength) ? "Free month" : "Free trial"}: day{" "}
              {trialDay(new Date(bill.trial_ends_at), now, trialLength)} of {trialLength}.
            </b>{" "}
            {bill.cancel_at_period_end ? (
              `It ends on ${localDay(bill.trial_ends_at)} and you won't be charged.`
            ) : (
              <>
                <b>{chargeLine}.</b> We email you 3 days before. Cancel any time before then and you
                pay nothing.
              </>
            )}
          </span>
          {bill.cancel_at_period_end && org.isOwner && (
            <PlanButton action={openBillingPortal} fields={fields} label="Keep my plan" />
          )}
        </section>
      )}

      {bill.cancel_at_period_end && bill.status !== "trialing" && bill.current_period_end && (
        <section className="border-line bg-subtle flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3">
          <span className="text-sm">
            <b>Your plan ends on {localDay(bill.current_period_end)}.</b> Until then everything
            keeps working.
          </span>
          {org.isOwner && (
            <PlanButton action={openBillingPortal} fields={fields} label="Keep my plan" />
          )}
        </section>
      )}

      <section className="card hexbg border-honey-border flex flex-wrap items-center justify-between gap-4 border p-6">
        <div className="flex flex-wrap items-center gap-5">
          <PlanBees plan={planId} />
          <div className="flex flex-col gap-1">
            <h3 className="font-display text-[30px] leading-tight font-semibold">{plan.name}</h3>
            <span className="text-ink-2 text-sm">{price.line}</span>
            {chargeLine && <b className="text-sm font-semibold">{chargeLine}</b>}
          </div>
        </div>
        <a href="#change-plan" className="action-link text-sm">
          Change plan
        </a>
      </section>

      <section className="card flex flex-col p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <b className="text-[15px] font-semibold">AI replies this month</b>
          <span className="text-sm">
            <b className="font-display text-[22px] font-semibold">
              {limit.used.toLocaleString("en-US")}
            </b>{" "}
            of {limit.allowance.toLocaleString("en-US")}
          </span>
        </div>
        <div className="mt-3 mb-1.5 flex items-center gap-4">
          <CombMeter used={limit.used} allowance={limit.allowance} />
          {limit.level === "reached" && <RestingBee />}
        </div>
        <span className="meta">
          Each cell is {perCell} replies. Waggle refills the comb on {day(limit.resetsAt)}.
          {topUps.carried > 0 && ` Includes ${topUps.carried} carried over from last month.`}
        </span>
        {note && (
          <div
            role="status"
            className={
              limit.level === "reached"
                ? "border-honey bg-honey-tint mt-4 flex flex-col gap-2 rounded-xl border p-4"
                : "border-honey-border bg-honey-tint mt-4 rounded-xl border px-4 py-3"
            }
          >
            <b className="text-[15px]">{note.title}</b>
            <span className="text-ink-2 text-sm">
              {limit.level === "reached" ? note.body : `${note.body}`}
            </span>
            {limit.level === "reached" && org.isOwner && (
              <div className="flex flex-wrap gap-2">
                <TopUpButton
                  action={buyTopUpNow}
                  orgId={org.id}
                  card={card}
                  label={`+${EXTRAS.topUp.replies} replies for $${EXTRAS.topUp.usd}`}
                  usd={EXTRAS.topUp.usd}
                  replies={EXTRAS.topUp.replies}
                  // HIG part 2 (8 Dec): with the card declined, Update card is the one honey
                  // button (the top-up charges that same card); alone, the top-up stays honey.
                  honey={bill.status !== "past_due"}
                />
                {planId === "solo" && (
                  <PlanButton
                    action={choosePlan}
                    fields={{
                      ...fields,
                      plan: "business",
                      interval: bill.billing_interval ?? "month",
                    }}
                    label={`Upgrade to ${PLANS.business.name}`}
                    className="items-start"
                  />
                )}
              </div>
            )}
          </div>
        )}

        <div className="mt-4">
          <Row
            label="Connected accounts"
            value={
              <b className="font-semibold">
                {accounts} of {allowance}
                {bill.extra_accounts > 0 && (
                  <span className="text-ink-3 font-normal">
                    {" "}
                    · includes {bill.extra_accounts} extra
                  </span>
                )}
              </b>
            }
          >
            {org.isOwner && (
              <>
                {bill.extra_accounts > 0 && (
                  <PlanButton
                    action={changeExtraAccounts}
                    fields={{ ...fields, delta: "-1" }}
                    label="Remove one"
                    quiet
                  />
                )}
                <PlanButton
                  action={changeExtraAccounts}
                  fields={{ ...fields, delta: "1" }}
                  label={`+ Add an account · $${EXTRAS.accountUsd}/mo`}
                />
                {freeMonth && bill.trial_ends_at && (
                  <span className="text-ink-3 basis-full text-xs">
                    {freeMonthExtraNote(chargeDay(bill.trial_ends_at, zone))}
                  </span>
                )}
              </>
            )}
          </Row>
          <Row
            label="Extra replies"
            value={
              <span>
                +{EXTRAS.topUp.replies} for ${EXTRAS.topUp.usd}, one time
                {topUps.thisMonth > 0 && (
                  <span className="text-ink-3"> · {topUps.thisMonth} bought this month</span>
                )}
              </span>
            }
          >
            {org.isOwner && limit.level !== "reached" && (
              <TopUpButton
                action={buyTopUpNow}
                orgId={org.id}
                card={card}
                label={`Buy ${EXTRAS.topUp.replies} more`}
                usd={EXTRAS.topUp.usd}
                replies={EXTRAS.topUp.replies}
              />
            )}
          </Row>
          <Row
            label="Automatic top-up"
            value={
              <span className="text-ink-3 text-sm">
                {bill.auto_top_up ? "On" : "Off"} · at most {EXTRAS.autoTopUp.maxPerMonth} a month,
                email receipt each time
              </span>
            }
          >
            {org.isOwner && (
              <PlanButton
                action={setAutoTopUp}
                fields={{ ...fields, on: bill.auto_top_up ? "0" : "1" }}
                label={bill.auto_top_up ? "Turn off" : "Turn on"}
              />
            )}
          </Row>
          {plan.yearlyUsd !== null && !isCustomPrice(planId) && (
            <Row
              label={bill.billing_interval === "year" ? "Pay monthly" : "Pay yearly"}
              value={
                <span className="text-ink-3 text-sm">
                  {bill.billing_interval === "year"
                    ? `$${plan.monthlyUsd} a month`
                    : `$${plan.yearlyUsd} a year, 2 months free`}
                </span>
              }
            >
              {org.isOwner && (
                <PlanButton
                  action={choosePlan}
                  fields={{
                    ...fields,
                    plan: planId,
                    interval: bill.billing_interval === "year" ? "month" : "year",
                  }}
                  label={
                    bill.billing_interval === "year" ? "Switch to monthly" : "Switch to yearly"
                  }
                />
              )}
            </Row>
          )}
          {org.isOwner && (
            <>
              <Row
                label="Payment method"
                value={
                  <span className={card ? undefined : "text-ink-3"}>
                    {card ?? "On file with Stripe"}
                  </span>
                }
              >
                <PlanButton action={openBillingPortal} fields={fields} label="Change" />
              </Row>
              <Row
                label="Invoices and cancelling"
                value={<span className="text-ink-3 text-sm">In Stripe&apos;s billing page</span>}
              >
                <PlanButton action={openBillingPortal} fields={fields} label="Open" quiet />
              </Row>
            </>
          )}
        </div>
      </section>
      {!org.isOwner && (
        <p className="meta">You see what&apos;s counted, not the card or invoices.</p>
      )}

      {bill && (
        <Suspense fallback={null}>
          <UsageAtCostCard orgId={org.id} bill={bill} />
        </Suspense>
      )}

      <section id="change-plan" className="flex scroll-mt-6 flex-col gap-3">
        <h3 className="text-base font-semibold">Change plan</h3>
        <PlanCards
          orgId={org.id}
          plans={cards}
          current={planId}
          currentInterval={bill.billing_interval === "year" ? "year" : "month"}
          live
          mayChange={org.isOwner}
          action={choosePlan}
        />
        <span className="meta">
          Moving up or down is prorated: you pay or get credit for the rest of this period.{" "}
          {NEVER_DARK}
        </span>
      </section>
    </div>
  );
}

/**
 * The upgrade screen (Free plan, approved 20 Nov): one screen, opened from every limit
 * (`/plan?upgrade=<reason>`). Its title says which limit was hit, then "To …, upgrade to Solo or
 * above" and the plan that lifts it. Never an add-on.
 */
function UpgradePanel({
  reason,
  orgId,
  isOwner,
  owners,
  plans,
  live,
  interval = "month",
  trial = false,
  trialDays = TRIAL.days,
}: {
  reason: UpgradeReason;
  orgId: string;
  isOwner: boolean;
  owners: string;
  plans: Record<PlanId, Plan>;
  live: boolean;
  interval?: "month" | "year";
  /** The first paid plan starts with a free trial. */
  trial?: boolean;
  /** How long: the first month (30 days), more with banked referral months. */
  trialDays?: number;
}) {
  // Numbers from the plans as staff set them (decision 10).
  const copy = upgradeCopy(reason, plans);
  const target = plans[copy.plan];
  return (
    <section
      id="upgrade"
      aria-labelledby="upgrade-title"
      className="border-honey bg-surface flex scroll-mt-6 flex-col gap-3 rounded-2xl border-2 p-6 shadow-[0_18px_50px_rgba(23,20,15,0.10)]"
    >
      <span className="text-honey-text text-xs font-bold tracking-wide uppercase">
        {live ? "Plan limit" : "Free plan limit"}
      </span>
      <h3 id="upgrade-title" className="font-display text-[24px] leading-tight font-semibold">
        {copy.title}
      </h3>
      <p className="text-ink-2 max-w-[640px]">{copy.why}</p>
      <b className="text-[15px]">{upgradeLine(reason)}</b>
      <div className="bg-page border-line flex max-w-[480px] flex-col gap-1.5 rounded-xl border px-4 py-3.5 text-sm">
        <span className="flex justify-between gap-4">
          <b className="font-display text-lg font-semibold">{target.name}</b>
          <b>${target.monthlyUsd}/mo</b>
        </span>
        <span className="meta">{perDay(target.monthlyUsd)}</span>
        {planBullets(target)
          .slice(1, 4)
          .map((b) => (
            <span key={b} className="text-ink-2">
              {b}
            </span>
          ))}
      </div>
      {isOwner ? (
        <div className="flex flex-wrap items-center gap-4">
          {getStripe() ? (
            <PlanButton
              action={choosePlan}
              fields={{ orgId, plan: copy.plan, interval }}
              label={trial ? startTrialLabel(trialDays) : upgradeLabel(reason)}
              pendingLabel="Starting…"
              honey
              className="items-start"
            />
          ) : (
            <span className="meta">Paid plans aren&apos;t set up on this server yet.</span>
          )}
          <a href="/plan" className="action-link text-sm">
            Not now
          </a>
        </div>
      ) : (
        <p className="text-ink-2 text-sm">Ask {owners} (Owner) to upgrade the plan.</p>
      )}
      {!live && (
        <span className="meta">
          {trial
            ? `A card starts it: ${trialDays === TRIAL.days ? "your first month free" : `${trialDays} days free`}, then $${target.monthlyUsd} a month. We email you 3 days before the first charge; cancel before then and you pay nothing.`
            : "Card at checkout. Cancel any time and you go back to Free."}
        </span>
      )}
    </section>
  );
}
