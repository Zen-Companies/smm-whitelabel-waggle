import Link from "next/link";
import { Check } from "lucide-react";
import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
import { checkoutPageHref, loadPlans, NEXT_POSTS_FROM } from "@/features/billing";
import { getServiceClient } from "@/lib/supabase/service";
import { nextPlatform } from "./dms-path";
import { loadMorePlaces } from "./missed-view";
import { PRIMARY } from "./setup-frame";

// Combined onboarding, part 3 (approved 5 Dec, board RCombinedFlow2): Walter's Q6 "Plan" on lane
// 3, at /connect-more?from=next-posts (Q5's Start my free month, Q7b's). "Post everywhere and plan
// your month", how many of the places customers message from they use, Solo with $0 today and
// Start my free month (our checkout page in Walter's words, Q8), Team and Business behind "See
// Team and Business plans" (the full plan page). Paying returns to /setup/scheduled (Q9), which
// schedules the saved posts (fix 5's job too) and suggests the next account.

/** Q8's checkout from lane 3: back here when they back out; Q9 after the card. */
export function engagementCheckoutHref(connect: string | null): string {
  const q = connect ? `?connect=${encodeURIComponent(connect)}&` : "?";
  return checkoutPageHref({
    plan: "solo",
    interval: "month",
    returnTo: `/setup/scheduled${q}`,
    cancelPath: `/connect-more?from=${NEXT_POSTS_FROM}&checkout=cancelled`,
    from: "engagement",
  });
}

/** How many platform marks the row shows before "+N more". */
const ROW = 5;

export async function EngagementPlanView({
  tenantId,
  cancelled,
}: {
  tenantId: string;
  /** Back from the checkout without a card. */
  cancelled: boolean;
}) {
  const db = getServiceClient();
  const [plans, places] = await Promise.all([loadPlans(db), loadMorePlaces(db, tenantId)]);
  const available = places.more.map((m) => m.platform);
  const connect = nextPlatform(places.connected, available);
  const solo = plans.solo;
  const using = Math.max(1, places.using);
  const total = using + available.length;
  const row = [...(places.connected ? [places.connected] : []), ...available].slice(0, ROW);
  const more = total - row.length;
  return (
    <div className="mx-auto flex w-full max-w-[520px] flex-col gap-4">
      <Link
        href="/setup/next-posts"
        className="text-ink-2 hover:text-ink inline-flex min-h-11 items-center self-start text-sm font-medium"
      >
        ← Back to your posts
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[26px] leading-tight font-semibold">
          Post everywhere and plan your month
        </h1>
        <p className="text-ink-2 text-[14.5px]">
          One post goes to every account you add, on the day you pick.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <b className="text-[14px] font-semibold">
          You&apos;re using {using} of {total} places customers message you
        </b>
        <span className="flex flex-wrap items-center gap-1.5" aria-hidden>
          {row.map((p, i) => (
            <span key={p} className={cn(i >= using && "opacity-40")}>
              <PlatformMark platform={p} size={26} />
            </span>
          ))}
          {more > 0 && <span className="text-ink-3 text-[12.5px] font-semibold">+{more} more</span>}
        </span>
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
            "One post to every account at once",
            "Schedule a month of posts ahead",
            `Up to ${solo.accounts} accounts`,
            "Comments, messages and reviews in one inbox, answered fast",
          ].map((line) => (
            <li key={line} className="flex items-start gap-2">
              <Check
                className="text-success mt-0.5 size-4 shrink-0"
                strokeWidth={2.6}
                aria-hidden
              />
              <span>{line}</span>
            </li>
          ))}
        </ul>
        <Link
          href={engagementCheckoutHref(connect)}
          className={cn(PRIMARY, "min-h-12 no-underline")}
        >
          Start my free month
        </Link>
        <p className="text-ink-3 text-center text-[12.5px]">Your card isn&apos;t charged today.</p>
      </section>
      <Link
        href={`/connect-more?from=${NEXT_POSTS_FROM}&all=1`}
        className="text-ink-2 hover:text-ink inline-flex min-h-11 items-center self-center text-sm font-medium underline"
      >
        See Team and Business plans
      </Link>
      {/* Same way out as the DMs path's plan page (HIG pass, 7 Dec): never stuck on a sell. */}
      <Link
        href="/catch-up"
        className="text-ink-2 hover:text-ink -mt-2 inline-flex min-h-11 items-center self-center text-sm font-medium underline"
      >
        Not now, stay on Free
      </Link>
    </div>
  );
}
