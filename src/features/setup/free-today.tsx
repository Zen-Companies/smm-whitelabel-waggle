import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Check, ChevronRight, Lock } from "lucide-react";
import { cn } from "cn";
import { PlatformMark } from "@/components/app/platform-mark";
import { AutomationsWeek } from "@/features/automations";
import { loadPlans, orgOnFree, PLAN_HREF, soloLocks, type SoloLock } from "@/features/billing";
import { can } from "@/features/orgs";
import { getCurrentTenant } from "@/features/tenants";
import { quietPathEnabled } from "@/lib/flags/quiet-path";
import { platformLabel } from "@/lib/social/platforms";
import { getServiceClient } from "@/lib/supabase/service";
import { loadAnswerQueue, type QueueItem } from "./answer-queue";
import { ANSWER_HREF, DMS_PLAN_FROM, nextPlatform } from "./dms-path";
import { FreeHomeView, loadEngagementHome } from "./free-home";
import {
  followUpLine,
  followUpTitle,
  notReachingLine,
  onlyConnectedTitle,
  shortAge,
  welcomeBack,
} from "./free-today-words";
import { loadMorePlaces } from "./missed-view";
import { PRIMARY } from "./setup-frame";

// Combined onboarding, part 4 (decision 2, approved 5 Dec; QUIET_PATH_ENABLED): a Free owner's
// Today is Walter's Free home, in the app with its tabs. It leads with starting the free month,
// then the messages waiting (Answer now → /setup/answer), then, on the engagement pick, the next
// saved post (part 3's FreeHomeView), then the locked Solo rows (→ the plan page). Paid owners,
// team members and the switch off keep today's Today.

const PLAN_PAGE = `/connect-more?from=${DMS_PLAN_FROM}`;

/** Today's content: Walter's Free home for a Free owner (switch on), else `children`. */
export async function FreeTodayOr({ children }: { children: React.ReactNode }) {
  if (!quietPathEnabled()) return children;
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, "billing.view")) return children;
  const db = getServiceClient();
  if (!(await orgOnFree(db, tenant.organizationId).catch(() => false))) return children;
  return <FreeToday tenant={tenant} />;
}

async function FreeToday({
  tenant,
}: {
  tenant: {
    id: string;
    organizationId: string;
    name: string | null;
    zernioProfileId: string | null;
  };
}) {
  const db = getServiceClient();
  const now = new Date();
  const [{ data: t }, plans, places, queue] = await Promise.all([
    db.from("tenants").select("start_path").eq("id", tenant.id).single(),
    loadPlans(db),
    loadMorePlaces(db, tenant.id),
    loadAnswerQueue(db, tenant.id, now).catch(() => [] as QueueItem[]),
  ]);
  // Nothing connected yet: Connect first (as What's waiting did).
  if (!places.connected) redirect("/connect");
  const locks = <SoloRows locks={soloLocks(plans.free)} />;
  // Board "RAutomationsPage" (11 Dec): what automations did this week, as on Today, only when
  // something ran. Streams in; never holds the home up.
  const automations = (
    <Suspense fallback={null}>
      <AutomationsWeek tenantId={tenant.id} profileId={tenant.zernioProfileId} />
    </Suspense>
  );
  // The engagement pick: part 3's Free home (Q1a before the first post, Q7b after it).
  if (t?.start_path === "engagement") {
    return (
      <FreeHomeView home={await loadEngagementHome(db, tenant)}>
        {automations}
        {locks}
      </FreeHomeView>
    );
  }
  const solo = plans.solo;
  const platformName = platformLabel(places.connected);
  const next = nextPlatform(
    places.connected,
    places.more.map((m) => m.platform),
  );
  const ready = queue.filter((q) => !!q.draft);
  return (
    <main className="mx-auto flex w-full max-w-[560px] flex-col gap-4 px-4 py-6 md:py-10">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[24px] leading-tight font-semibold md:text-[28px]">
          {welcomeBack(tenant.name?.trim() || null)}
        </h1>
        <p className="text-ink-2 text-[14px]">
          You&apos;re on Free. Waggle writes the replies, you tap send.
        </p>
      </div>

      {/* Decision 2: the free month leads. */}
      <section className="border-honey bg-honey-tint flex flex-col gap-2.5 rounded-[18px] border-[1.5px] p-4">
        <span className="font-display text-honey-text text-[12px] font-bold tracking-[0.1em] uppercase">
          {solo.name} · first month free
        </span>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[14px]">
          {[
            `${solo.accounts} accounts, all in one inbox`,
            "Auto-reply when you're ready",
            `${solo.replies} replies written a month`,
            "One post to every account, scheduled ahead",
          ].map((l) => (
            <li key={l} className="flex items-start gap-2">
              <Check
                className="text-success mt-0.5 size-4 shrink-0"
                strokeWidth={2.6}
                aria-hidden
              />
              {l}
            </li>
          ))}
        </ul>
        <p className="m-0 text-[13.5px]">
          <b className="font-semibold">$0 today</b> · then ${solo.monthlyUsd} a month · cancel any
          time
        </p>
        <Link href={PLAN_PAGE} className={cn(PRIMARY, "w-full no-underline")}>
          Start my free month
        </Link>
      </section>

      {places.using <= 1 && (
        <Link
          href={PLAN_PAGE}
          className="border-honey-border bg-surface hover:border-honey text-ink flex items-center gap-3 rounded-2xl border px-3.5 py-3 no-underline"
        >
          <span className="flex shrink-0 items-center gap-1" aria-hidden>
            <PlatformMark platform={places.connected} size={20} />
            {next && (
              <span className="opacity-40">
                <PlatformMark platform={next} size={20} />
              </span>
            )}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <b className="text-[14px] font-semibold">{onlyConnectedTitle(platformName)}</b>
            <span className="text-ink-2 text-[12.5px]">
              {notReachingLine(next ? platformLabel(next) : null)}{" "}
              <span className="text-honey-text font-semibold underline">Add it</span>
            </span>
          </span>
          <ChevronRight className="text-ink-3 size-4 shrink-0" aria-hidden />
        </Link>
      )}

      {queue.length > 0 ? (
        <section className="card flex flex-col gap-3 p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-[15px] font-semibold">{followUpTitle(queue.length)}</h2>
            <span className="text-ink-3 text-[12.5px]">{platformName}</span>
          </div>
          <p className="text-ink-2 m-0 text-[13.5px]">{followUpLine(ready.length > 0)}</p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {queue.slice(0, 2).map((q) => (
              <li
                key={q.itemId}
                className="border-line flex items-center gap-2.5 rounded-xl border px-3 py-2"
              >
                <PlatformMark platform={q.platform} size={18} />
                <span className="min-w-0 flex-1 truncate text-[13.5px]">
                  {q.text.trim() ? `“${q.text.replace(/\s+/g, " ").trim()}”` : q.author}
                </span>
                <span className="text-ink-3 shrink-0 text-[12px] tabular-nums">
                  {shortAge(q.receivedAt, now)}
                </span>
              </li>
            ))}
          </ul>
          <Link href={ANSWER_HREF} className={cn(PRIMARY, "w-full no-underline")}>
            Answer now
          </Link>
        </section>
      ) : (
        <section className="card flex flex-col gap-1 p-4">
          <h2 className="text-[15px] font-semibold">Nothing waiting</h2>
          <p className="text-ink-2 m-0 text-[13.5px]">Waggle is watching from now on.</p>
        </section>
      )}

      {automations}
      {locks}
    </main>
  );
}

/** Walter's "On Solo" rows: locked in place, each opening the plan page (no toasts). */
function SoloRows({ locks }: { locks: SoloLock[] }) {
  if (!locks.length) return null;
  return (
    <section aria-labelledby="on-solo" className="flex flex-col gap-2">
      <h2 id="on-solo" className="text-ink-3 m-0 text-[12px] font-bold tracking-[0.1em] uppercase">
        On Solo
      </h2>
      {locks.map((l) => (
        <Link
          key={l.key}
          href={PLAN_HREF}
          className="border-line bg-subtle text-ink hover:border-honey flex items-center gap-3 rounded-2xl border px-3.5 py-3 no-underline"
        >
          <Lock className="text-ink-3 size-4 shrink-0" strokeWidth={2} aria-hidden />
          <span className="flex min-w-0 flex-1 flex-col">
            <b className="text-[14px] font-semibold">{l.title}</b>
            <span className="text-ink-2 text-[12.5px]">{l.line}</span>
          </span>
          <ChevronRight className="text-ink-3 size-4 shrink-0" aria-hidden />
        </Link>
      ))}
    </section>
  );
}
