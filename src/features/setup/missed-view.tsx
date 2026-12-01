import Link from "next/link";
import { cookies } from "next/headers";
import { cn } from "cn";
import { can } from "@/features/orgs";
import { orgOnFree } from "@/features/billing";
import { loadPlatformStatuses, statusOf } from "@/features/platforms";
import { getCurrentTenant } from "@/features/tenants";
import { CONNECTABLE, platformLabel } from "@/lib/social/platforms";
import { getCurrentUser } from "@/lib/supabase/server";
import { getServiceClient, type ServiceClient } from "@/lib/supabase/service";
import { AnswerFlow } from "./answer-flow";
import { answeredSinceLine, loadAnswerQueue, loadReturnFacts } from "./answer-queue";
import { firstNameOf } from "./copy";
import { MarkMissedSeen } from "./missed-seen";
import { MoreAccounts, type MoreChip } from "./more-accounts";
import { LAST_VISIT_COOKIE } from "./missed-visit";
import { PRIMARY, QUIET } from "./setup-frame";
import { WaggleHandles } from "./waggle-handles";
import { BeeDivider } from "./bee-divider";
import { TrustBadge } from "./trust-badge";

// Free is back (board "The whole Free flow", approved 1 Dec, section G): a Free Owner opens on
// "What's waiting" each visit, with live numbers from the Inbox and what Waggle answered since
// the last visit, and the + chips pitch (more accounts = Solo or Team). /missed/answer answers
// them one at a time.

const MORE_FIRST = ["tiktok", "facebook", "instagram", "googlebusiness"] as const;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** The places not connected yet, in the pitch's order. */
export async function loadMorePlaces(
  db: ServiceClient,
  tenantId: string,
): Promise<{ connected: string | null; using: number; more: MoreChip[] }> {
  const [{ data: accounts }, statuses] = await Promise.all([
    db
      .from("social_accounts")
      .select("platform, created_at")
      .eq("tenant_id", tenantId)
      .order("created_at"),
    loadPlatformStatuses(db),
  ]);
  const have = new Set((accounts ?? []).map((a) => a.platform));
  const places = [
    ...MORE_FIRST,
    ...CONNECTABLE.filter((p) => !(MORE_FIRST as readonly string[]).includes(p)),
  ];
  return {
    connected: accounts?.[0]?.platform ?? null,
    using: have.size,
    more: places
      .filter((p) => !have.has(p) && statusOf(statuses, p) === "available")
      .map((p) => ({ platform: p, label: platformLabel(p) })),
  };
}

function Shell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <main
      className={cn(
        "mx-auto flex w-full flex-col gap-4 px-4 py-6 md:py-10",
        wide ? "max-w-[1080px] md:px-8" : "max-w-[560px]",
      )}
    >
      {children}
    </main>
  );
}

/** /missed: the return visit. Anyone but a Free Owner goes on to Today. */
export async function MissedReturnView() {
  const tenant = await getCurrentTenant();
  const db = getServiceClient();
  const now = new Date();
  const [user, onFree, jar] = await Promise.all([
    getCurrentUser(),
    orgOnFree(db, tenant.organizationId),
    cookies(),
  ]);
  const isOwner = can(tenant.role, "billing.view");
  const lastRaw = Number(jar.get(LAST_VISIT_COOKIE)?.value);
  const since =
    Number.isFinite(lastRaw) && lastRaw > 0 && lastRaw < now.getTime()
      ? new Date(lastRaw)
      : new Date(now.getTime() - WEEK_MS);
  const [facts, places] = await Promise.all([
    loadReturnFacts(db, tenant.id, since, now),
    loadMorePlaces(db, tenant.id),
  ]);
  const platform = places.connected ? platformLabel(places.connected) : "your account";
  const waiting = facts.closeToday + facts.commentsOpen;
  const answered = answeredSinceLine(facts);
  const name = firstNameOf(user.user_metadata?.full_name, user.email);
  return (
    <Shell wide>
      <MarkMissedSeen waiting={waiting} visit="return" />
      {/* Desktop (2 Dec): what's waiting with the buttons under it on the left, the pitch and
          what Waggle does on the right, the bee's trail between. A phone reads it top to bottom
          and ends on the buttons, so everything is seen before them. */}
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:gap-x-8 md:gap-y-4">
        <div className="flex min-w-0 flex-col gap-4 md:col-start-1 md:row-start-1">
          <div className="flex flex-col gap-1">
            <h1 className="font-display text-[22px] leading-tight font-semibold md:text-[26px]">
              {waiting > 0
                ? `Welcome back, ${name}. Here’s what’s waiting`
                : `Welcome back, ${name}`}
            </h1>
            <p className="text-ink-2 text-[14px]">On your {platform} · checked just now</p>
          </div>

          {answered && (
            <p className="border-success/30 bg-success-soft text-success rounded-2xl border px-4 py-3 text-sm font-medium">
              ✓ {answered}
            </p>
          )}

          {waiting === 0 && facts.lockedSince === 0 ? (
            <div className="border-success/30 bg-success-soft text-success rounded-2xl border p-4 text-center">
              <b className="font-display text-lg font-semibold">✓ All caught up</b>
              <p className="text-sm">Nothing waiting on your {platform}.</p>
            </div>
          ) : (
            <div className="border-line bg-surface flex flex-col overflow-hidden rounded-2xl border">
              {facts.lockedSince > 0 && (
                <div className="bg-danger-soft border-danger-border text-danger flex items-baseline gap-3 border-b p-4">
                  <b className="font-display text-[32px] leading-none font-bold tabular-nums">
                    {facts.lockedSince}
                  </b>
                  <span className="text-sm font-semibold">
                    Locked since your last visit: they waited more than 24 hours.
                  </span>
                </div>
              )}
              {waiting > 0 && (
                <div className="bg-success-soft grid grid-cols-2 gap-2.5 p-4">
                  <Tile
                    n={facts.closeToday}
                    text={facts.closeToday === 1 ? "DM that closes today" : "DMs that close today"}
                  />
                  <Tile
                    n={facts.commentsOpen}
                    text={
                      facts.commentsOpen === 1 ? "comment with no reply" : "comments with no reply"
                    }
                  />
                </div>
              )}
            </div>
          )}
        </div>
        <div className="md:col-start-2 md:row-span-2 md:row-start-1 md:flex">
          <BeeDivider />
        </div>
        <div className="flex min-w-0 flex-col gap-5 md:col-start-3 md:row-span-2 md:row-start-1 md:pt-1">
          {isOwner && onFree && <MoreAccounts platform={platform} more={places.more} />}
          <WaggleHandles />
        </div>
        <div className="flex flex-col gap-3 self-start md:col-start-1 md:row-start-2">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {waiting > 0 && (
              <Link href="/catch-up/reply" className={cn(PRIMARY, "no-underline")}>
                Answer {waiting === 1 ? "this one" : `these ${waiting}`} now
              </Link>
            )}
            {isOwner && onFree && (
              <Link
                href="/connect-more"
                className={cn(
                  waiting > 0
                    ? "border-line bg-surface hover:border-honey inline-flex min-h-11 items-center justify-center rounded-xl border px-4 text-sm font-semibold"
                    : PRIMARY,
                  "no-underline",
                )}
              >
                {waiting > 0 ? "Skip, add another platform" : "Add another platform"}
              </Link>
            )}
            <Link href="/today" className={cn(QUIET, "justify-center no-underline")}>
              Go to dashboard
            </Link>
          </div>
          <TrustBadge />
        </div>
      </div>
    </Shell>
  );
}

function Tile({ n, text }: { n: number; text: string }) {
  return (
    <div className="border-success/25 bg-surface flex flex-col rounded-xl border p-3">
      <b className="text-success text-[26px] leading-none font-semibold tabular-nums">{n}</b>
      <span className="text-ink-2 text-sm">{text}</span>
    </div>
  );
}

/** /missed/answer: one at a time, live from the Inbox. */
export async function MissedAnswerView() {
  const tenant = await getCurrentTenant();
  if (!can(tenant.role, "replies.approve")) {
    return (
      <Shell>
        <p>
          An owner or admin answers these. <Link href="/today">Go to dashboard</Link>
        </p>
      </Shell>
    );
  }
  const db = getServiceClient();
  const now = new Date();
  const [queue, places, onFree] = await Promise.all([
    loadAnswerQueue(db, tenant.id, now),
    loadMorePlaces(db, tenant.id),
    orgOnFree(db, tenant.organizationId),
  ]);
  return (
    <Shell wide>
      <AnswerFlow
        queue={queue}
        platform={places.connected ?? "instagram"}
        platformName={places.connected ? platformLabel(places.connected) : "your account"}
        more={onFree && can(tenant.role, "billing.view") ? places.more : []}
        backHref="/catch-up"
        todayHref="/today"
      />
    </Shell>
  );
}
