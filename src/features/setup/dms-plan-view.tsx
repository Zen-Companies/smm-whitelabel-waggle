import Link from "next/link";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "cn";
import {
  checkoutAllowed,
  checkoutPageHref,
  loadPlans,
  NEXT_POSTS_FROM,
  TalkToUs,
} from "@/features/billing";
import type { PaidPlanId } from "@/features/billing";
import { isPlatformId, platformLabel } from "@/lib/social/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import {
  DMS_PLAN_FROM,
  dmsPlanBack,
  dmsPlanBackParam,
  nextPlatform,
  onFreeChip,
  planTitle,
} from "./dms-path";
import { ExitLink } from "./exit-link";
import { loadMorePlaces } from "./missed-view";
import { PRIMARY, SECONDARY } from "./setup-frame";

// Combined onboarding, part 2 (approved 5 Dec): Walter's 8 "Plan", worded for adding accounts, on
// /connect-more?from=dms. Solo first (its free month), Team as a row, Business opens Talk to us
// (8a) in place of the plans. The prices and numbers come from the plans config (Staff → Plans).
// The platform picked before paying (?connect=) is the one 9b suggests after the card.

/** Where the free month's checkout returns: 9b, Connect your next account. */
export const NEXT_ACCOUNT_PATH = "/setup/next-account";

function checkoutHref(
  plan: PaidPlanId,
  connect: string | null,
  lane: "dms" | "posts" = "dms",
  backParam = "",
): string {
  const q = connect ? `?connect=${encodeURIComponent(connect)}&` : "?";
  // Lane 3's "See Team and Business plans" (HIG pass, 7 Dec): the same page, its own way back.
  if (lane === "posts") {
    return checkoutPageHref({
      plan,
      interval: "month",
      returnTo: `/setup/scheduled${q}`,
      cancelPath: `/connect-more?from=${NEXT_POSTS_FROM}&all=1&checkout=cancelled`,
      from: "engagement",
    });
  }
  return checkoutPageHref({
    plan,
    interval: "month",
    returnTo: `${NEXT_ACCOUNT_PATH}${q}`,
    cancelPath: `/connect-more?from=${DMS_PLAN_FROM}${connect ? `&connect=${encodeURIComponent(connect)}` : ""}${backParam}&checkout=cancelled`,
    from: "dms",
  });
}

export async function DmsPlanView({
  tenantId,
  businessName,
  firstName,
  connect: rawConnect,
  talk,
  cancelled,
  lane = "dms",
  cameFrom = null,
}: {
  tenantId: string;
  businessName: string;
  firstName: string | null;
  connect: string | null;
  /** Business's Talk to us (8a). */
  talk: boolean;
  /** Back from the checkout without a card. */
  cancelled: boolean;
  /** "posts": lane 3's full plan page (its checkout returns, back link and heading). */
  lane?: "dms" | "posts";
  /** Onboarding P9: ?back= (where ← Back goes on the DMs path). */
  cameFrom?: string | null;
}) {
  const db = getServiceClient();
  const [plans, places] = await Promise.all([loadPlans(db), loadMorePlaces(db, tenantId)]);
  const available = places.more.map((m) => m.platform);
  const connect =
    rawConnect && isPlatformId(rawConnect) && available.includes(rawConnect)
      ? rawConnect
      : nextPlatform(places.connected, available);
  const solo = plans.solo;
  // Shown as Team (its id stays "business").
  const team = plans.business;
  const posts = lane === "posts";
  const backParam = posts ? "" : dmsPlanBackParam(cameFrom);
  const soloHref = checkoutHref("solo", connect, lane, backParam);
  const back = posts
    ? `/connect-more?from=${NEXT_POSTS_FROM}&all=1`
    : `/connect-more?from=${DMS_PLAN_FROM}${connect ? `&connect=${connect}` : ""}${backParam}`;
  if (talk) {
    return (
      <TalkToUs
        businessName={businessName}
        firstName={firstName}
        backHref={back}
        soloHref={soloHref}
        homeHref="/catch-up"
      />
    );
  }
  const teamHref = checkoutAllowed(team)
    ? checkoutHref("business", connect, lane, backParam)
    : `${back}&talk=1`;
  return (
    <div className="mx-auto flex w-full max-w-[520px] flex-col gap-4">
      <Link
        href={posts ? `/connect-more?from=${NEXT_POSTS_FROM}` : dmsPlanBack(cameFrom)}
        className="text-ink-2 hover:text-ink inline-flex min-h-11 items-center self-start text-sm font-medium"
      >
        ← Back
      </Link>
      <span className="border-line bg-surface text-ink-2 self-start rounded-full border px-3 py-1 text-[12.5px] font-semibold">
        {onFreeChip(Math.max(1, places.using))}
      </span>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[26px] leading-tight font-semibold">
          {posts
            ? "Post everywhere and plan your month"
            : planTitle(connect ? platformLabel(connect) : null)}
        </h1>
        <p className="text-ink-2 text-[14.5px]">Pick a plan to connect more accounts.</p>
      </div>
      {cancelled && (
        <p
          role="status"
          className="border-honey-border bg-honey-tint rounded-xl border px-4 py-3 text-sm"
        >
          No card was added, so nothing changed. Try again, or use another card.
        </p>
      )}
      <section
        aria-labelledby="solo-title"
        className="border-honey bg-surface flex flex-col gap-3 rounded-2xl border-[1.5px] p-5 shadow-[0_8px_24px_rgba(23,20,15,0.08)]"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="solo-title" className="font-display text-[20px] font-semibold">
            {solo.name}
          </h2>
          <span className="bg-honey-tint text-honey-text rounded-full px-2.5 py-0.5 text-xs font-bold">
            First month free
          </span>
        </div>
        <div>
          <b className="font-display text-[30px] leading-none font-semibold">$0 today</b>
          <p className="text-ink-2 mt-1 text-[14px]">
            Then ${solo.monthlyUsd} a month. Cancel any time.
          </p>
        </div>
        <ul className="flex flex-col gap-1.5 text-[14px]">
          {[
            <>
              <b className="font-semibold">{solo.accounts} accounts</b>, all in one inbox
            </>,
            <>Auto-reply when you&apos;re ready</>,
            <>{solo.replies} replies written a month</>,
            <>One post to every account, scheduled ahead</>,
          ].map((line, i) => (
            <li key={i} className="flex items-start gap-2">
              <Check
                className="text-success mt-0.5 size-4 shrink-0"
                strokeWidth={2.6}
                aria-hidden
              />
              <span>{line}</span>
            </li>
          ))}
        </ul>
        <Link href={soloHref} className={cn(PRIMARY, "min-h-12 no-underline")}>
          Start my free month
        </Link>
        <p className="text-ink-3 text-center text-[12.5px]">Your card isn&apos;t charged today.</p>
      </section>
      {/* HIG pass (owner, 7 Dec): Team opens in place (a disclosure row) with what it includes
          and its own button, instead of going straight to the checkout. */}
      <details className="group border-line bg-surface open:border-honey rounded-2xl border">
        <summary className="hover:bg-subtle flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3.5 [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 flex-1 flex-col">
            <b className="text-[15px] font-semibold">{team.name}</b>
            <span className="text-ink-2 text-[13px]">
              {team.accounts} accounts · invite your team
            </span>
          </span>
          <b className="text-[15px] font-semibold">${team.monthlyUsd}/mo</b>
          <ChevronDown
            className="text-ink-3 size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
            aria-hidden
          />
        </summary>
        <div className="flex flex-col gap-3 px-4 pb-4">
          <ul className="flex flex-col gap-1.5 text-[14px]">
            {[
              <>
                <b className="font-semibold">{team.accounts} accounts</b>, all in one inbox
              </>,
              team.features.team ? <>Invite your team</> : null,
              team.features.autoReply ? <>Auto-reply when you&apos;re ready</> : null,
              <>{team.replies} replies written a month</>,
              <>One post to every account, scheduled ahead</>,
            ]
              .filter(Boolean)
              .map((line, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Check
                    className="text-success mt-0.5 size-4 shrink-0"
                    strokeWidth={2.6}
                    aria-hidden
                  />
                  <span>{line}</span>
                </li>
              ))}
          </ul>
          <Link href={teamHref} className={cn(SECONDARY, "w-full no-underline")}>
            Choose {team.name}
          </Link>
        </div>
      </details>
      <Link
        href={`${back}&talk=1`}
        className="border-line bg-surface hover:border-honey text-ink flex items-center gap-3 rounded-2xl border px-4 py-3.5 no-underline"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <b className="text-[15px] font-semibold">{plans.team.name}</b>
          <span className="text-ink-2 text-[13px]">Many locations or a big team</span>
        </span>
        <b className="text-honey-text text-[14px] font-semibold">Talk to us</b>
        <ChevronRight className="text-ink-3 -ml-1.5 size-4 shrink-0" aria-hidden />
      </Link>
      {/* A real way out (onboarding P5, 11 Dec), straight to Today: the offer is right here. */}
      <ExitLink
        how="go_home"
        to="/today"
        offer={false}
        className="text-ink-2 hover:text-ink inline-flex min-h-11 items-center self-center text-sm font-medium underline"
      >
        Not now, stay on Free
      </ExitLink>
    </div>
  );
}
