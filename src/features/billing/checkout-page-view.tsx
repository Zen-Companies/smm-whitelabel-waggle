import Link from "next/link";
import type React from "react";
import { Lock } from "lucide-react";
import { BeeBody } from "@/components/app/bee";
import { Mark } from "@/components/app/brand";
import { PlatformMark } from "@/components/app/platform-mark";
import { platformLabel } from "@/lib/social/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { viewerTimeZone } from "@/lib/time/viewer-zone";
import { checkoutPageHref, type CheckoutPageParams } from "./checkout-page-link";
import { quietCancelPath } from "./checkout-return";
import { CheckoutPageForm } from "./checkout-page-form";
import { firstChargeAt } from "./first-charge";
import {
  checkoutAllowed,
  EXTRAS,
  planBullets,
  startTrialLabel,
  TRIAL,
  workerBeeFirst,
  type PaidPlanId,
} from "./plans";
import { activeSeasonal } from "./promotions";
import { loadPromotions } from "./promotions-store";
import { chargeDay } from "./trial-reminder";
import { loadPlans } from "./usage";

/**
 * /checkout (board "Embedded checkout", approved 3 Dec): the free month paid for on our own page.
 * Our side: the business, "Your first month is free" (the running promotion's label above it),
 * what they're waiting on, what the plan includes and the promises; Stripe's form beside it
 * (below it on a phone, the key lines first so the form is reached fast).
 */
export async function CheckoutPageView({
  orgId,
  page,
  businessName,
  waiting,
  posts = null,
  notNow = null,
}: {
  orgId: string;
  page: CheckoutPageParams;
  businessName: string | null;
  /**
   * Onboarding P5 (11 Dec): the onboarding checkout's "Not now, stay on Free" as a real way out of
   * onboarding (setup's form, passed in by the page). Null: the plain link to Free's home.
   */
  notNow?: React.ReactNode;
  /** What "What you missed" has waiting, on the platform connected first (null: nothing known). */
  waiting: { count: number; platform: string } | null;
  /**
   * Setup's saved posts not yet out (quiet accounts, 6a, 4 Dec): "3 posts ready to schedule: Tue 8,
   * Fri 11, Tue 15 Dec" leads instead of the messages waiting.
   */
  posts?: { count: number; days: string } | null;
}) {
  const db = getServiceClient();
  const now = new Date();
  const [plans, promotions, zone] = await Promise.all([
    loadPlans(db),
    loadPromotions(),
    viewerTimeZone(),
  ]);
  const plan = plans[page.plan];
  const promo = activeSeasonal(now, promotions);
  // A running promotion's longer free days, never fewer than the usual month.
  const days = Math.max(TRIAL.days, promo?.trialDays ?? 0);
  const firstCharge = chargeDay(firstChargeAt({ start: now, freeDays: days }), zone);
  const free = days === 30 ? "Your first month is free" : `Your first ${days} days are free`;
  const other: PaidPlanId | null =
    page.plan === "solo" && checkoutAllowed(plans.business)
      ? "business"
      : page.plan !== "solo" && checkoutAllowed(plans.solo)
        ? "solo"
        : null;
  const lines = workerBeeFirst(planBullets(plan)).filter(
    (b) => !/^1 business|^Unlimited businesses/.test(b),
  );
  const price = `$${plan.monthlyUsd}`;
  // Combined onboarding (5 Dec): opened from Walter's plan page, in his words.
  if (page.from === "dms" || page.from === "engagement") {
    return (
      <WalterCheckout
        orgId={orgId}
        page={page}
        posts={page.from === "engagement" ? posts : null}
        planName={plan.name}
        monthlyUsd={plan.monthlyUsd}
        days={days}
        label={startTrialLabel(days)}
        notNow={notNow}
      />
    );
  }
  const summary = (
    <div className="flex flex-col gap-1.5">
      {promo && (
        <span className="bg-honey text-ink self-start rounded-full px-2.5 py-0.5 text-xs font-bold tracking-wide uppercase">
          {promo.bar.label || promo.name}
        </span>
      )}
      <h1 className="font-display m-0 text-[28px] leading-tight font-semibold md:text-[34px]">
        {free}
      </h1>
      <p className="text-ink-2 m-0 text-[15px]">
        <b className="text-ink font-semibold">$0 today</b> · then {price} a month from {firstCharge}{" "}
        · {plan.name}
      </p>
    </div>
  );
  return (
    <main className="mx-auto grid w-full max-w-[1040px] gap-8 px-4 py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,440px)] md:gap-12 md:px-8 md:py-10">
      <section className="flex min-w-0 flex-col gap-5" aria-label="Your plan">
        <div className="flex items-center gap-2.5">
          <Mark size={30} />
          {businessName && <span className="text-ink-2 text-sm font-medium">{businessName}</span>}
        </div>
        {summary}
        {posts ? (
          <p className="border-honey-border bg-honey-tint m-0 flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm">
            <span className="font-display text-[20px] leading-none font-semibold">
              {posts.count}
            </span>
            <span>
              <b className="font-semibold">post{posts.count === 1 ? "" : "s"} ready to schedule</b>
              <span className="hidden sm:inline">: {posts.days}</span>
            </span>
          </p>
        ) : (
          waiting &&
          (waiting.count > 0 ? (
            <p className="border-honey-border bg-honey-tint m-0 flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm">
              <PlatformMark platform={waiting.platform} size={22} />
              <span>
                <b className="font-semibold">
                  {waiting.count} message{waiting.count === 1 ? "" : "s"} waiting
                </b>{" "}
                on {platformLabel(waiting.platform)}
              </span>
            </p>
          ) : (
            <p className="text-ink-2 m-0 flex items-center gap-2.5 text-sm">
              <svg width="22" height="15" viewBox="0 0 24 16" aria-hidden>
                <BeeBody flutter={false} />
              </svg>
              Worker Bee is watching your {platformLabel(waiting.platform)}
            </p>
          ))
        )}
        {/* What's included: open on a computer, folded on a phone so the form is reached fast. */}
        <details className="group md:open:block" open>
          <summary className="text-ink cursor-pointer list-none text-sm font-semibold md:pointer-events-none">
            What you get <span className="text-ink-3 md:hidden">▾</span>
          </summary>
          <ul className="m-0 mt-2.5 flex list-none flex-col gap-2 p-0 text-[14.5px]">
            {lines.map((b) => (
              <li key={b} className="flex items-start gap-2">
                <span aria-hidden className="text-honey">
                  ⬢
                </span>
                <span>{b}</span>
              </li>
            ))}
            <li className="flex items-start gap-2">
              <span aria-hidden className="text-honey">
                ⬢
              </span>
              <span>Cancel any time in Your plan</span>
            </li>
          </ul>
        </details>
        <ul className="text-ink-2 m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
          <li>✓ We email you 3 days before your first charge.</li>
          <li>✓ Cancel before {firstCharge} and you won&apos;t pay a thing.</li>
          <li>
            ✓ We check your card with a $1 hold, released right away. Prepaid cards aren&apos;t
            accepted.
          </li>
        </ul>
        {other && (
          <Link
            href={checkoutPageHref({ ...page, plan: other })}
            className="text-ink-2 hover:text-ink self-start text-sm font-medium underline"
          >
            Want {plans[other].name} instead? ${plans[other].monthlyUsd} a month,{" "}
            {plans[other].accounts} platforms (then ${EXTRAS.accountUsd} each)
          </Link>
        )}
      </section>
      <section
        className="border-line bg-surface flex h-fit flex-col gap-4 rounded-2xl border p-4 md:p-6"
        aria-label="Pay with Stripe"
      >
        <CheckoutPageForm
          orgId={orgId}
          plan={page.plan}
          interval={page.interval}
          ok={page.returnTo}
          no={page.cancelPath}
          label={startTrialLabel(days)}
        />
        <Link
          href={page.cancelPath}
          className="text-ink-2 hover:text-ink inline-flex min-h-11 items-center self-center text-sm"
        >
          Not now, back to Waggle
        </Link>
      </section>
    </main>
  );
}

/** The platform 9b connects next, from the checkout's return address (?connect=). */
function nextFrom(returnTo: string | null): string | null {
  if (!returnTo) return null;
  const v = new URL(returnTo, "http://waggle.local").searchParams.get("connect");
  return v && /^[a-z]{2,30}$/.test(v) ? v : null;
}

/**
 * Walter's 9 "Start your free month" (combined onboarding, approved 5 Dec) on our own page with
 * Stripe's form inside: SOLO · FIRST MONTH FREE, Today $0 / After 30 days $49/mo, the three honey
 * lines, Not now, stay on Free. A refused card shows his 9a band in place (the form's own decline).
 */
function WalterCheckout({
  orgId,
  page,
  posts,
  planName,
  monthlyUsd,
  days,
  label,
  notNow,
}: {
  orgId: string;
  page: CheckoutPageParams;
  notNow: React.ReactNode;
  /** Lane 3 (part 3, Q8): the saved posts this free month schedules. */
  posts: { count: number; days: string } | null;
  planName: string;
  monthlyUsd: number;
  days: number;
  label: string;
}) {
  const next = nextFrom(page.returnTo);
  // Lane 3 (part 3): from the posts' plan page, in the engagement words.
  const lane3 = page.from === "engagement";
  // Owner, 7 Dec: Back returns to the page the checkout came from (the plan page, the post's
  // "+ Add", What you missed), not always a plan page; "Back to plans" only when it is one.
  const back =
    quietCancelPath(page.cancelPath) ??
    (lane3 ? "/connect-more?from=next-posts" : "/connect-more?from=dms");
  const backToPlans = back.startsWith("/connect-more");
  const free = days === 30 ? "FIRST MONTH FREE" : `FIRST ${days} DAYS FREE`;
  const after = days === 30 ? "After 30 days" : `After ${days} days`;
  return (
    <main className="mx-auto flex w-full max-w-[520px] flex-col gap-4 px-4 py-5 md:py-8">
      <div className="flex items-center justify-between gap-3">
        <Link
          href={back}
          className="text-ink-2 hover:text-ink inline-flex min-h-11 items-center text-sm font-medium"
        >
          {backToPlans ? "← Back to plans" : "← Back"}
        </Link>
        <span className="text-success inline-flex items-center gap-1.5 text-[13px] font-semibold">
          <Lock className="size-3.5" aria-hidden strokeWidth={2.5} />
          Secure checkout
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <span className="font-display text-honey-text text-[12.5px] font-bold tracking-[0.1em] uppercase">
          {planName} · {free}
        </span>
        <h1 className="font-display text-[26px] leading-tight font-semibold">
          Start your free month
        </h1>
      </div>
      <div className="border-line bg-surface grid grid-cols-2 overflow-hidden rounded-2xl border">
        <div className="border-line flex flex-col gap-0.5 border-r p-3.5">
          <span className="text-ink-2 text-[12.5px]">Today</span>
          <b className="text-success font-display text-[24px] leading-none font-semibold">$0</b>
        </div>
        <div className="flex flex-col gap-0.5 p-3.5">
          <span className="text-ink-2 text-[12.5px]">{after}</span>
          <span>
            <b className="font-display text-[24px] leading-none font-semibold">${monthlyUsd}</b>
            <span className="text-ink-2 text-[13px]">/mo</span>
          </span>
        </div>
      </div>
      {posts && posts.count > 0 && (
        <p className="border-line bg-surface m-0 flex flex-col gap-0.5 rounded-xl border px-3.5 py-2.5 text-sm">
          <b className="font-semibold">
            {posts.count} post{posts.count === 1 ? "" : "s"} ready to schedule
          </b>
          <span className="text-ink-2">{posts.days}</span>
        </p>
      )}
      <section
        className="border-line bg-surface flex flex-col gap-4 rounded-2xl border p-4"
        aria-label="Pay with Stripe"
      >
        <CheckoutPageForm
          orgId={orgId}
          plan={page.plan}
          interval={page.interval}
          ok={page.returnTo}
          no={page.cancelPath}
          label={label}
          declined={{
            line: `$0 today, then $${monthlyUsd} a month ${after.toLowerCase()}. Your Free account and your replies are safe either way.`,
          }}
        />
      </section>
      <ul className="border-honey-border bg-honey-tint m-0 flex list-none flex-col gap-1.5 rounded-2xl border p-4 text-[13.5px]">
        <li>We email you 3 days before the first charge.</li>
        <li>Cancel any time in Your plan, in one tap.</li>
        {lane3
          ? next && <li>Next: connect {platformLabel(next)}, so every post goes to both.</li>
          : next && (
              <li>Next: connect {platformLabel(next)}. Waggle reads its last 30 days too.</li>
            )}
      </ul>
      <p className="text-ink-3 m-0 text-center text-[12px]">
        We check your card with a $1 hold, released right away. Prepaid cards aren&apos;t accepted.
      </p>
      {notNow ?? (
        <Link
          href="/catch-up"
          className="text-ink-2 hover:text-ink inline-flex min-h-11 items-center self-center text-sm font-medium underline"
        >
          Not now, stay on Free
        </Link>
      )}
    </main>
  );
}
